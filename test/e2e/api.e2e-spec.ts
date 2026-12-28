import { CONFIG } from '../../src/config/config.loader';
import type { ModuleConfig } from '../../src/config/config.types';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import { randomUUID } from 'node:crypto';
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createServer, Server } from 'node:http';
import { AddressInfo } from 'node:net';
import { execFile } from 'node:child_process';
import { setTimeout as delay } from 'node:timers/promises';
import { INestApplication } from '@nestjs/common';
import { getConnectionToken } from '@nestjs/mongoose';
import { Connection } from 'mongoose';

jest.setTimeout(30000);
const dir = mkdtempSync(join(tmpdir(), 'evals-test-')),
  key = randomUUID(),
  host = randomUUID(),
  supervisorKey = randomUUID(),
  pinned = randomUUID();
let app: INestApplication, base: string, provider: Server;
const schema = {
  type: 'object',
  properties: { ok: { type: 'boolean' } },
  required: ['ok'],
  additionalProperties: false,
};
const historical = {
  id: 'a',
  systemPrompt: 'Look up an existing record before creating one. '.repeat(12),
  availableTools: [
    {
      name: 'lookup',
      description: 'Find by ID',
      inputSchema: { type: 'object', required: ['id'] },
    },
    { name: 'create' },
  ],
};
const data = {
  name: 'Fixtures',
  cases: [
    { id: 'one', input: 'Create a record', plan: { goal: 'Check the ID' }, referenceIds: ['a'] },
  ],
  references: [
    { ...historical, steps: [{ tool: 'create', args: {}, output: { id: 123 } }] },
    {
      id: 'b',
      systemPrompt: 'Other case only',
      availableTools: [],
      steps: [{ tool: 'hidden', args: {}, output: false }],
    },
  ],
};
const plan = {
  name: 'Draft',
  mode: 'external',
  models: ['baseline'],
  repetitions: 1,
  runSchema: schema,
  experimentSchema: schema,
  criteria: [{ name: 'quality', metric: 'resultRate', path: '/ok', op: '>=', value: 100 }],
};
const text = { id: 'close', seq: 1, text: 'Finished', calls: [], final: true };
const decision = { verdict: 'pass', observation: 'OK', replies: [] };
const result = { value: { ok: true } };
const packets: string[] = [];
const contexts: unknown[] = [];
const catalogPackets: string[] = [];
beforeAll(async () => {
  provider = createServer(async (req, res) => {
    let raw = '';
    for await (const chunk of req) raw += chunk;
    const packet = JSON.parse(JSON.parse(raw).messages[1].content);
    if (!packet.event && packet.instructions) {
      const content =
        packet.instructions === 'invalid'
          ? { input: 'X', inputSource: { kind: 'reference' } }
          : { input: { question: 'Order status?' } };
      res.end(
        JSON.stringify({
          choices: [{ message: { content: JSON.stringify(content) } }],
          usage: { cost: 0.01 },
        }),
      );
      return;
    }
    packets.push(packet.event.kind);
    contexts.push(packet.referenceContexts);
    const id = packet.catalog?.id;
    if (id) catalogPackets.push(JSON.stringify(packet));
    const answer =
      packet.event.kind !== 'turn'
        ? result
        : id
          ? !packet.catalogLookups
            ? { catalogQuery: { id, op: 'search', query: 'contact' } }
            : packet.catalogLookups.length === 1
              ? { catalogQuery: { id, op: 'describe', names: ['find_contact'] } }
              : decision
          : packet.steps.length
            ? decision
            : { search: { referenceId: 'a' } };
    res.end(
      JSON.stringify({
        choices: [{ message: { content: JSON.stringify(answer) } }],
        usage: {
          total_tokens: 12,
          prompt_tokens: 10,
          completion_tokens: 2,
          prompt_tokens_details: { cached_tokens: 4 },
        },
      }),
    );
  });
  await new Promise<void>((ok) => provider.listen(0, '127.0.0.1', ok));
  process.env.EVALS_CONFIG = join(dir, 'config.yml');
  const dbName = 'evals_test_' + randomUUID().replaceAll('-', '');
  writeFileSync(
    process.env.EVALS_CONFIG,
    JSON.stringify({
      server: { port: 0 },
      mcp: { enabled: true },
      database: {
        provider: 'mongodb',
        uri: 'mongodb://127.0.0.1:' + (process.env.TEST_MONGO_PORT ?? 27017) + '/' + dbName,
      },
      extensions: {
        properties: [
          {
            name: 'clientUID',
            index: true,
            type: 'string',
            required: true,
            entities: '*',
            source: 'header',
            headerName: 'x-client-uid',
          },
        ],
      },
      auth: {
        enabled: true,
        strategy: 'api-key',
        apiKeys: [
          {
            name: 'admin',
            key,
            trustedScopeHeaders: true,
            roles: ['author', 'reader', 'supervisor', 'host'],
          },
          {
            name: 'observer',
            key: supervisorKey,
            trustedScopeHeaders: true,
            roles: ['supervisor'],
          },
          { name: 'host', key: host, trustedScopeHeaders: true, roles: ['host'] },
          { name: 'pinned', key: pinned, roles: ['reader'], scope: { clientUID: 'a' } },
        ],
      },
      supervisor: {
        enabled: true,
        endpoint: 'http://127.0.0.1:' + (provider.address() as AddressInfo).port,
        model: 'fixture',
        usdPerMillion: { input: 1, cached: 0.5, output: 2 },
        apiKey: randomUUID(),
      },
    }),
    { mode: 0o600 },
  );
  const { makeApp } = await import('../../src/main');
  app = await makeApp();
  await app.listen(0, '127.0.0.1');
  base = (await app.getUrl()) + '/api/v1';
});
afterAll(async () => {
  if (app) {
    const db = app.get<Connection>(getConnectionToken());
    if (/^evals_test_[a-f0-9]{32}$/.test(db.name)) await db.dropDatabase();
    await app.close();
  }
  provider?.close();
  rmSync(dir, { recursive: true, force: true });
});
type Headers = Record<string, string>;
async function api(
  path: string,
  body?: unknown,
  headers: Headers = {},
  status = body ? 201 : 200,
  method = body ? 'POST' : 'GET',
) {
  const r = await fetch(base + path, {
    method,
    headers: {
      'content-type': 'application/json',
      'x-api-key': key,
      'x-client-uid': 'a',
      ...headers,
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  const payload = r.status === 204 ? null : await r.json();
  if (r.status !== status)
    throw Error(
      method +
        ' ' +
        path +
        ' returned ' +
        r.status +
        ' instead of ' +
        status +
        ' ' +
        JSON.stringify(payload).slice(0, 200),
    );
  return payload;
}
async function launch(mode = 'external') {
  const d = await api('/datasets', data);
  const req = { ...plan, datasetId: d.id, mode };
  const token = { 'idempotency-key': randomUUID() };
  const e = await api('/experiments', req, token);
  return {
    d,
    e,
    req,
    token,
    path: '/experiments/' + e.id,
    run: '/experiments/' + e.id + '/runs/' + e.runs[0].id,
  };
}
test('health, OpenAPI, access, tenant boundaries and idempotent launch', async () => {
  expect((await (await fetch(base.replace('/api/v1', '/health/ready'))).json()).database).toBe(
    'connected',
  );
  const docs = (await (await fetch(base + '/docs-json')).json()).paths;
  const launchDocs = docs['/api/v1/experiments'].post;
  expect(launchDocs.requestBody.content['application/json'].schema.properties).toHaveProperty(
    'models',
  );
  expect(launchDocs.requestBody.content['application/json'].schema.properties).not.toHaveProperty(
    'idempotencyKey',
  );
  expect(docs['/api/v1/datasets'].parameters[0].name).toBe('x-client-uid');
  await api('/datasets', undefined, { 'x-api-key': '' }, 401);
  await api('/datasets', undefined, { 'x-client-uid': '' }, 400);
  const { e, d, path, req, token, run } = await launch();
  expect((await api('/datasets?limit=1')).pagination.limit).toBe(1);
  expect((await api('/experiments', req, token)).id).toBe(e.id);
  await api('/experiments', { ...req, name: 'different' }, token, 409);
  await api('/datasets/' + d.id, undefined, { 'x-client-uid': 'b' }, 404);
  await api(path, undefined, { 'x-client-uid': 'b' }, 404);
  await api(path, undefined, { 'x-client-uid': 'b', 'x-api-key': pinned }, 403);
  await api(path, undefined, { 'x-api-key': host }, 403);
  expect(await api(run + '/input', undefined, { 'x-api-key': host })).toEqual({
    input: data.cases[0].input,
    model: 'baseline',
    supportsEndOnWait: true,
  });
  expect((await api('/experiments')).data.length).toBeGreaterThan(0);
  await api(path + '/cancel', {}, {}, 200);
  await api(run + '/turns', text, {}, 409);
});
test('lease fencing, evidence isolation, durable event retries and versioned results', async () => {
  const { path, run, e } = await launch();
  const first = await api(path + '/leases', { owner: 'external' });
  const old = { 'x-evals-lease': first.leaseId };
  await api(path + '/leases', { owner: 'racer' }, {}, 409);
  await api(path + '/leases/renew', {}, old, 200);
  await api(path + '/leases/release', {}, old, 200);
  const second = await api(path + '/leases', { owner: 'replacement' });
  const h = { 'x-evals-lease': second.leaseId };
  expect(await api(path)).not.toHaveProperty('lease');
  await api(path + '/events/next', undefined, old, 409);
  expect((await api(path + '/events/next', undefined, h)).status).toBe('idle');
  const call = { ...text, final: false, id: 't1', calls: [{ id: 'c1', tool: 'create', args: {} }] };
  await api(run + '/turns', call);
  await api(run + '/turns', call);
  await api(run + '/turns', { ...call, text: 'conflict' }, {}, 409);
  expect(await api(run + '/turns/t1/output')).toEqual({ ready: false });
  const context = await api(run + '/context', undefined, h);
  expect(context.referenceIds).toEqual(['a']);
  expect(context.referenceContexts).toEqual([historical]);
  expect(context.run.readSteps).toEqual([]);
  const event = await api(path + '/events/next?wait=1', undefined, h);
  const url = path + '/events/' + event.id + '/responses';
  const answer = {
    ...decision,
    replies: [
      {
        id: 'c1',
        output: { id: 456 },
        assessment: { timing: 'ok' },
        source: 'reference',
        evidence: ['a:1'],
      },
    ],
    patch: { id: 456 },
  };
  await api(url, answer, h, 400);
  await api(run + '/evidence', { referenceId: 'b' }, h, 404);
  expect((await api(run + '/evidence', { tool: 'create' }, h, 200)).steps[0].id).toBe('a:1');
  await api(url, decision, h, 400);
  for (const mismatch of [
    { source: 'synthetic' },
    { source: 'reference', evidence: [] },
    { source: 'unknown' },
  ]) {
    await api(url, { ...answer, replies: [{ ...answer.replies[0], ...mismatch }] }, h, 400);
  }
  const receipts = await Promise.all([api(url, answer, h, 200), api(url, answer, h, 200)]);
  expect(receipts.map((r) => r.status).sort()).toEqual(['accepted', 'duplicate']);
  await api(url, { ...answer, verdict: 'fail' }, h, 409);
  expect(await api(run + '/turns/t1/output')).toEqual({
    ready: true,
    replies: [{ id: 'c1', output: { id: 456 } }],
  });
  const reviewedRun = (await api(run + '/context', undefined, h)).run;
  expect(reviewedRun.turns[0].decision.replies[0].source).toBe('reference');
  expect(reviewedRun.state).toEqual({ id: 456 });
  await api(run + '/turns', { ...text, seq: 2 });
  for (const kind of ['turn', 'run_result', 'experiment_result']) {
    const current = await api(path + '/events/next', undefined, h);
    expect(current.kind).toBe(kind);
    const endpoint = path + '/events/' + current.id + '/responses';
    if (kind !== 'turn') await api(endpoint, { value: { ok: 'bad' } }, h, 422);
    await api(endpoint, kind === 'turn' ? decision : result, h, 200);
  }
  expect((await api(path + '/results')).balance.approved).toBe(true);
  expect((await api(path + '/results')).billing.combined.costUsd).toBeNull();
  const edit = { value: { ok: false }, version: 1, reason: 'Correction' };
  const target = path + '/results/' + e.runs[0].id;
  await api(target, edit, h, 200, 'PUT');
  await api(target, edit, h, 409, 'PUT');
  const reviewed = await api(path + '/results');
  expect(reviewed.status).toBe('review_required');
  expect(reviewed.balance.approved).toBe(false);
  await api(path + '/results/experiment', { ...edit, version: 2 }, h, 200, 'PUT');
  expect((await api(path + '/results')).status).toBe('completed');
});
test('internal supervisor searches evidence and finishes both schemas through a local model stub', async () => {
  const { path, run } = await launch('internal');
  await api(path + '/leases', { owner: 'racer' }, {}, 409);
  await api(run + '/turns', {
    ...text,
    usage: { inputTokens: 10, cachedTokens: 3, outputTokens: 5, costUsd: 0.01, latencyMs: 1 },
  });
  for (let i = 0; i < 80; i++) {
    const e = await api(path);
    if (e.status === 'completed') {
      expect(e.supervisorUsage).toHaveLength(4);
      expect(packets).toEqual(['turn', 'turn', 'run_result', 'experiment_result']);
      expect(contexts).toEqual([[historical], [historical], [historical], undefined]);
      expect(e.balance.approved).toBe(true);
      expect(e.billing.combined.tokens).toBe(63);
      expect(e.billing.combined.cached).toBe(19);
      expect(e.billing.combined.costUsd).toBeCloseTo(0.010048, 8);
      expect(e.billing.runs[e.runs[0].id].combined.tokens).toBe(51);
      const review = { version: 1, value: { ok: false }, reason: 'Manual review' };
      const target = path + '/results/experiment';
      await api(target, review, { 'x-api-key': pinned }, 403, 'PUT');
      const corrected = await api(target, review, {}, 200, 'PUT');
      expect(corrected.author).toBe('admin');
      expect(corrected.version).toBe(2);
      return;
    }
    await delay(150);
  }
  throw Error('Internal evaluation did not finish');
});
test('CLI can claim and answer a real HTTP event', async () => {
  const { path, e, run } = await launch();
  const cli = (args: string[], leaseId = '', input?: object) =>
    new Promise<Record<string, string>>((resolve, reject) => {
      const child = execFile(
        process.execPath,
        ['cli/bin/devic-evals.js', ...args],
        {
          env: {
            ...process.env,
            EVALS_API_URL: base,
            EVALS_API_KEY: key,
            EVALS_LEASE_ID: leaseId,
            EVALS_EXTENSION_HEADERS: JSON.stringify({ 'x-client-uid': 'a' }),
          },
        },
        (err, out) => (err ? reject(err) : resolve(JSON.parse(out))),
      );
      child.stdin?.end(input ? JSON.stringify(input) : undefined);
    });
  expect(await cli(['generate-input'], '', { instructions: 'Draft a question' })).toMatchObject({
    input: { question: 'Order status?' },
    inputSource: { kind: 'synthetic' },
  });
  const { leaseId } = await cli(['claim', e.id, '--owner', 'cli']);
  await api(run + '/turns', text);
  const event = await cli(['next', e.id], leaseId);
  await cli(['respond', e.id, event.id], leaseId, decision);
  expect((await api(run + '/turns/close/output')).ready).toBe(true);
  await api(path + '/cancel', {}, {}, 200);
});

async function mcp(headers: Headers, path = '/mcp') {
  const client = new Client({ name: 'evals-test', version: '1.0' });
  await client.connect(
    new StreamableHTTPClientTransport(new URL(base + path), { requestInit: { headers } }),
  );
  return client;
}
async function invoke(client: Client, name: string, args: Record<string, unknown>, error?: number) {
  const response = await client.callTool({ name, arguments: args });
  const payload = JSON.parse((response.content as { text: string }[])[0].text);
  if (error) {
    expect(response.isError).toBe(true);
    expect(payload.status).toBe(error);
  } else if (response.isError) throw Error(JSON.stringify(payload));
  return payload;
}
test('clientUID scopes datasets, experiments, profiles and access through both transports', async () => {
  const a = { 'x-api-key': key, 'x-client-uid': 'a' };
  const b = { ...a, 'x-client-uid': 'b' };
  const reader = { 'x-api-key': pinned };
  const info = await fetch(base + '/session', { headers: reader });
  expect(await info.json()).toMatchObject({
    scope: { clientUID: 'a' },
    roles: ['reader'],
    mcpEnabled: true,
  });
  expect((await fetch(base + '/session', { headers: { 'x-api-key': key } })).status).toBe(400);
  await api('/datasets', undefined, { 'x-client-uid': 'a, b' }, 400);
  await api('/datasets', { ...data, clientUID: 'b' }, a, 400);
  const one = await launch();
  const d = await api('/datasets', data, b);
  const e = await api('/experiments', { ...one.req, datasetId: d.id }, { ...b, ...one.token });
  expect(e.id).not.toBe(one.e.id);
  expect(
    (await api('/experiments', undefined, b)).data.some((x: { id: string }) => x.id === one.e.id),
  ).toBe(false);
  const db = app.get<Connection>(getConnectionToken());
  for (const id of [d.id, e.id])
    expect((await db.model('Entry').findById(id)).get('clientUID')).toBe('b');
  const config = {
    name: 'Audit',
    allowedTools: ['list_datasets', 'get_experiment', 'cancel_experiment'],
    readOnly: true,
  };
  const path = '/mcp-profiles';
  await api(path, { ...config, allowedTools: ['made_up'] }, a, 400);
  await api(path, config, reader, 403);
  const profile = await api(path, config, a);
  expect((await db.model('McpProfile').findById(profile.id)).get('clientUID')).toBe('a');
  expect(await api(path, undefined, b)).toEqual([]);
  const resource = path + '/' + profile.id;
  await api(resource, undefined, b, 404);
  await api(resource, { name: 'Other' }, b, 404, 'PATCH');
  await api(resource, undefined, b, 404, 'DELETE');
  const catalog = await api(path + '/available-tools');
  expect(new Set(catalog.map((t: { name: string }) => t.name)).size).toBe(30);
  expect(catalog.map((tool: { name: string }) => tool.name)).toEqual(
    expect.arrayContaining([
      'generate_input',
      'list_runs',
      'list_projects',
      'get_project',
      'create_project',
      'set_project_goals',
      'set_project',
      'set_archived',
    ]),
  );
  expect(catalog).toContainEqual(
    expect.objectContaining({
      name: 'get_experiment',
      writeAccess: false,
      parameters: expect.arrayContaining([
        expect.objectContaining({ name: 'experimentId', required: true }),
      ]),
    }),
  );
  const url = '/mcp/' + profile.id;
  await expect(mcp(b, url)).rejects.toThrow();
  await expect(mcp({ ...reader, 'x-client-uid': 'b' })).rejects.toThrow();
  await expect(mcp({ 'x-api-key': key })).rejects.toThrow();
  await expect(mcp({ ...a, origin: 'https://invalid.example' })).rejects.toThrow();
  const scopedKey = randomUUID();
  app.get<ModuleConfig>(CONFIG).auth.apiKeys!.push({
    name: 'profile-only',
    key: scopedKey,
    roles: ['author'],
    scope: { clientUID: 'a' },
    mcpProfileId: profile.id,
  });
  const only = { 'x-api-key': scopedKey };
  await api('/datasets', undefined, only, 403);
  await expect(mcp(only, '/mcp/another')).rejects.toThrow();
  const bound = await mcp(only);
  try {
    expect((await bound.listTools()).tools.map((t) => t.name).sort()).toEqual([
      'get_experiment',
      'list_datasets',
    ]);
    await invoke(bound, 'cancel_experiment', { experimentId: one.e.id }, 403);
  } finally {
    await bound.close();
  }
  const client = await mcp(a, url);
  const restricted = await mcp(reader);
  try {
    const args = { experimentId: one.e.id };
    expect((await client.listTools()).tools.map((t) => t.name).sort()).toEqual([
      'get_experiment',
      'list_datasets',
    ]);
    expect((await restricted.listTools()).tools.every((t) => t.annotations?.readOnlyHint)).toBe(
      true,
    );
    await invoke(client, 'cancel_experiment', args, 403);
    await invoke(client, 'get_experiment', { experimentId: e.id }, 404);
    await invoke(client, 'get_experiment', { ...args, clientUID: 'b' }, 400);
    expect((await invoke(client, 'get_experiment', args)).id).toBe(one.e.id);
    await api(resource, { readOnly: false }, a, 200, 'PATCH');
    expect((await client.listTools()).tools.length).toBe(3);
    await invoke(restricted, 'cancel_experiment', args, 403);
    await api(resource, undefined, a, 204, 'DELETE');
    await expect(client.listTools()).rejects.toThrow();
  } finally {
    await client.close();
    await restricted.close();
  }
});
test('MCP supervisor and REST host share the same run state, evidence and results', async () => {
  const client = await mcp({ 'x-api-key': key, 'x-client-uid': 'a' });
  try {
    const { id: projectId } = await invoke(client, 'create_project', { name: 'MCP project' });
    const goals = { minPassRate: 100, maxTotalCostUsd: 0.1 };
    await invoke(client, 'set_project_goals', { projectId, goals });
    expect((await invoke(client, 'get_project', { projectId })).goals).toEqual(goals);
    const draft = await invoke(client, 'generate_input', { instructions: 'Draft a question' });
    expect(draft.inputSource.kind).toBe('synthetic');
    const d = await invoke(client, 'create_dataset', {
      ...data,
      cases: [{ ...data.cases[0], inputSource: { kind: 'reference', referenceId: 'a' } }],
    });
    expect(d.cases[0].inputSource.referenceId).toBe('a');
    await invoke(client, 'set_project', { kind: 'datasets', id: d.id, projectId });
    const e = await invoke(client, 'create_experiment', {
      ...plan,
      mode: 'external',
      datasetId: d.id,
      idempotencyKey: randomUUID(),
    });
    const experimentId = e.id,
      runId = e.runs[0].id;
    const path = '/experiments/' + experimentId + '/runs/' + runId;
    const { leaseId } = await invoke(client, 'claim_experiment', { experimentId, owner: 'mcp' });
    const args = { experimentId, leaseId };
    await invoke(client, 'renew_lease', args);
    await api(path + '/turns', {
      ...text,
      id: 'create',
      final: false,
      calls: [{ id: 'one', tool: 'create', args: {} }],
    });
    const event = await invoke(client, 'next_event', args);
    const scoped = await invoke(client, 'get_run_context', { ...args, runId });
    expect(scoped.referenceContexts).toEqual([historical]);
    expect(scoped.goals).toEqual(goals);
    await invoke(client, 'search_evidence', { ...args, runId, referenceId: 'b' }, 404);
    const evidence = await invoke(client, 'search_evidence', { ...args, runId, referenceId: 'a' });
    const response = {
      ...decision,
      replies: [{ id: 'one', output: { id: 'tmp' }, evidence: [evidence.steps[0].id] }],
      patch: { id: 'tmp' },
    };
    await invoke(client, 'respond_to_event', { ...args, eventId: event.id, response });
    expect(await api(path + '/turns/create/output')).toEqual({
      ready: true,
      replies: [{ id: 'one', output: { id: 'tmp' } }],
    });
    expect((await invoke(client, 'get_run_context', { ...args, runId })).run.state).toEqual({
      id: 'tmp',
    });
    await api(path + '/turns', { ...text, seq: 2 });
    for (const kind of ['turn', 'run_result', 'experiment_result']) {
      const next = await invoke(client, 'next_event', args);
      expect(next.kind).toBe(kind);
      await invoke(client, 'respond_to_event', {
        ...args,
        eventId: next.id,
        response: kind === 'turn' ? decision : result,
      });
    }
    const results = await invoke(client, 'get_results', { experimentId });
    expect(results.balance.approved).toBe(true);
    expect(results.goalReport).toMatchObject({
      status: 'unknown',
      checks: expect.arrayContaining([
        { metric: 'minPassRate', target: 100, op: '>=', actual: 100, passed: true },
      ]),
    });
    await invoke(client, 'set_archived', { kind: 'runs', id: runId, experimentId, archived: true });
    expect((await invoke(client, 'list_runs', { experimentId })).data).toEqual([]);
    expect(
      (await invoke(client, 'list_runs', { experimentId, includeArchived: true })).data[0].id,
    ).toBe(runId);
    expect((await invoke(client, 'get_results', { experimentId })).goalReport).toEqual(
      results.goalReport,
    );
    await invoke(client, 'release_lease', args);
  } finally {
    await client.close();
  }
});

test('host-only MCP keys cannot access supervisor context or change experiment results', async () => {
  const { e, path } = await launch();
  const run = { experimentId: e.id, runId: e.runs[0].id };
  const client = await mcp({ 'x-api-key': host, 'x-client-uid': 'a' });
  try {
    const catalog = await client.listTools();
    expect(catalog.tools.map((tool) => tool.name).sort()).toEqual([
      'get_run_input',
      'get_turn_output',
      'list_experiments',
      'submit_turn',
    ]);
    expect(
      (await invoke(client, 'list_experiments', {})).data.some(
        (x: { id: string }) => x.id === e.id,
      ),
    ).toBe(true);
    expect(await invoke(client, 'get_run_input', run)).toEqual({
      supportsEndOnWait: true,
      model: 'baseline',
      input: data.cases[0].input,
    });
    await invoke(client, 'get_experiment', { experimentId: e.id }, 403);
    await invoke(client, 'submit_turn', { ...run, turn: text });
    expect(await invoke(client, 'get_turn_output', { ...run, turnId: text.id })).toEqual({
      ready: false,
    });
    await invoke(client, 'revise_result', {}, 403);
    await api(path + '/cancel', {}, {}, 200);
    await invoke(client, 'get_turn_output', { ...run, turnId: text.id }, 409);
  } finally {
    await client.close();
  }
});

test('the MCP switch disables transport without affecting the REST API', async () => {
  const cfg = app.get<ModuleConfig>(CONFIG);
  cfg.mcp!.enabled = false;
  try {
    await api('/mcp', { jsonrpc: '2.0', id: 1, method: 'tools/list' }, {}, 404);
    expect((await api('/session')).mcpEnabled).toBe(false);
  } finally {
    cfg.mcp!.enabled = true;
  }
  await api('/mcp', undefined, {}, 405);
  await api('/mcp', undefined, {}, 405, 'DELETE');
});

test('binds a named context variant to the host, supervisor and cost history', async () => {
  const { req } = await launch();
  const contextVariant = {
    id: 'trim',
    compaction: {
      enabled: true,
      triggerTokens: 9000,
      model: 'compact',
      prompt: 'Keep IDs',
      outputFormat: 'text',
    },
    offload: {
      enabled: true,
      keepTurns: 1,
      unit: 'exchange',
      replacement: 'template',
      template: 'Earlier {{count}}',
    },
  };
  const client = await mcp({ 'x-api-key': key, 'x-client-uid': 'a' });
  try {
    const e = await invoke(client, 'create_experiment', {
      ...req,
      contextVariants: [{ id: 'base' }, contextVariant],
      idempotencyKey: randomUUID(),
    });
    const path = '/experiments/' + e.id;
    const run = path + '/runs/' + e.runs[1].id;
    expect((await api(run + '/input')).contextVariant).toEqual(contextVariant);
    const binding = {
      executionId: randomUUID(),
      kind: 'agent',
      target: 'fixture',
      provider: 'local',
      model: e.models[0],
    };
    const headers = { 'x-evals-host': randomUUID() };
    const setup = { reasoningEffort: null, systemPrompt: 'test', fixedTools: [], contextVariant };
    await api(run + '/turns', text, headers, 409);
    await api(
      run + '/start',
      { ...binding, setup: { ...setup, contextVariant: { id: 'trim' } } },
      headers,
      409,
    );
    await api(run + '/start', { ...binding, setup }, headers);
    await api(run + '/turns', text, headers, 409);
    const usage = { inputTokens: 20, outputTokens: 4, cachedTokens: 8, latencyMs: 2, costUsd: 0.1 };
    const contextReport = {
      beforeTokens: 9001,
      afterTokens: 300,
      offloadedMessages: 5,
      compaction: { status: 'applied', usage },
    };
    const turn = { ...text, usage, contextReport };
    await api(run + '/turns', turn, headers);
    await api(run + '/turns', turn, headers);
    await api(
      run + '/turns',
      { ...turn, contextReport: { ...contextReport, afterTokens: 0 } },
      headers,
      409,
    );
    const lease = await api(path + '/leases', { owner: 'qa' });
    const context = await api(run + '/context', undefined, { 'x-evals-lease': lease.leaseId });
    expect(context.contextVariant).toEqual(contextVariant);
    expect(context.run.turns[0]).toMatchObject({
      contextReport,
      inferenceUsage: usage,
      usage: { costUsd: 0.2 },
    });
    expect((await api(path)).billing.executor).toMatchObject({
      tokens: 48,
      cached: 16,
      costUsd: 0.2,
    });
    await api(path + '/cancel', {}, {}, 200);
  } finally {
    await client.close();
  }
});

test('requires a confirmed effort and exposes only the reserved setup in run context', async () => {
  const { req } = await launch();
  const e = await api(
    '/experiments',
    { ...req, models: ['original'], reasoningEfforts: ['inherit', 'low'], criteria: [] },
    { 'idempotency-key': randomUUID() },
  );
  const path = '/experiments/' + e.id;
  const run = path + '/runs/' + e.runs[1].id;
  expect(await api(run + '/input')).toMatchObject({ model: 'original', reasoningEffort: 'low' });
  const headers = { 'x-evals-host': randomUUID() };
  const binding = {
    executionId: randomUUID(),
    kind: 'agent',
    target: 'fixture',
    provider: 'local',
    model: 'sample',
  };
  const setup = {
    baseModel: 'sample',
    baseReasoningEffort: 'high',
    reasoningEffort: 'low',
    systemPrompt: 'Use only the given tools',
    fixedTools: [{ name: 'find', inputSchema: { type: 'object' } }],
  };
  await api(run + '/turns', text, headers, 409);
  await api(run + '/start', binding, headers, 409);
  await api(
    run + '/start',
    { ...binding, setup: { ...setup, reasoningEffort: 'high' } },
    headers,
    409,
  );
  await api(run + '/start', { ...binding, setup: { ...setup, token: 'invalid' } }, headers, 400);
  await api(run + '/start', { ...binding, setup }, headers);
  const snapshot = await api(path);
  expect(snapshot.runs[1].host).not.toHaveProperty('keyDigest');
  expect(snapshot.agentSetups[snapshot.runs[1].host.setupId]).toEqual(setup);
  const lease = await api(path + '/leases', { owner: 'qa' });
  const h = { 'x-evals-lease': lease.leaseId };
  expect((await api(run + '/context', undefined, h)).agentSetup).toEqual(setup);
  expect(await api(path + '/runs/' + e.runs[0].id + '/context', undefined, h)).not.toHaveProperty(
    'agentSetup',
  );
  await api(path, undefined, { 'x-client-uid': 'b' }, 404);
  await api(path + '/cancel', {}, {}, 200);
});

test('project target, goal snapshots, tenant and independent archived visibility', async () => {
  const other = { 'x-client-uid': 'b' };
  const goals = {
    maxTotalCostUsd: 1,
    minPassRate: 95,
    maxMeanMessageLatencyMs: 250,
    maxMeanRunDurationMs: 3000,
    maxMeanTokensPerRun: 300,
  };
  const project = await api('/projects', {
    name: 'Contact search',
    target: { kind: 'agent', target: 'qa' },
    goals,
  });
  const projectId = project.id;
  const route = '/projects/' + projectId;
  await api(route, undefined, other, 404);
  await api('/projects', { name: 'bad', goals: { minPassRate: 101 } }, {}, 400);
  const d = await api('/datasets', { ...data, projectId });
  await api('/datasets', { ...data, projectId }, other, 404);
  const request = { ...plan, datasetId: d.id };
  const launch = async (extra = {}, status = 201) =>
    api('/experiments', { ...request, ...extra }, { 'idempotency-key': randomUUID() }, status);
  const key = { 'idempotency-key': randomUUID() };
  const experiment = await api('/experiments', request, key);
  const id = experiment.id;
  const run = experiment.runs[0].id;
  expect(experiment).toMatchObject({ projectId, goals });
  await api(route + '/goals', { minPassRate: 80 }, {}, 200, 'PUT');
  expect((await api('/experiments/' + id)).goals).toEqual(goals);
  expect((await launch()).goals).toEqual({ minPassRate: 80 });
  expect((await launch({ goals: { maxTotalCostUsd: 0 } })).goals).toEqual({ maxTotalCostUsd: 0 });
  await launch({ goals: { maxMeanRunDurationMs: -1 } }, 400);
  await launch({ projectId: 'elsewhere' }, 409);
  await api(
    '/experiments/' + id + '/runs/' + run + '/start',
    {
      executionId: randomUUID(),
      kind: 'agent',
      target: 'wrong',
      provider: 'local',
      model: 'baseline',
    },
    { 'x-evals-host': randomUUID() },
    409,
  );
  const toggle = (kind: string, id: string, archived = true) =>
    api(
      '/archive',
      { kind, id, archived, ...(kind === 'runs' ? { experimentId: experiment.id } : {}) },
      {},
      200,
    );
  const count = async (kind: string, all = false) =>
    (await api('/' + kind + '?projectId=' + projectId + '&includeArchived=' + all + '&limit=1'))
      .pagination.total;
  expect(await count('experiments')).toBe(3);
  const runsPath = '/experiments/' + id + '/runs';
  await api(runsPath + '/' + run + '/turns', text, {}, 409);
  expect((await api(runsPath)).pagination.total).toBe(experiment.runs.length);
  await toggle('runs', run);
  expect((await api(runsPath)).pagination.total).toBe(experiment.runs.length - 1);
  expect((await api(runsPath + '?includeArchived=true')).data[0]).toMatchObject({
    id: run,
    archivedAt: expect.any(String),
  });
  expect((await api('/experiments/' + id)).runs[0].archivedAt).toBeDefined();
  await toggle('runs', run, false);
  await toggle('datasets', d.id);
  await launch({}, 409);
  await toggle('experiments', id);
  expect(await count('experiments')).toBe(2);
  await api('/archive', { kind: 'projects', id: projectId, archived: true }, other, 404);
  await toggle('projects', projectId);
  expect(await count('experiments')).toBe(0);
  expect(await api('/experiments', request, key)).toMatchObject({ id, goals });
  await api('/experiments', { ...request, goals: {} }, key, 409);
  expect(await count('experiments', true)).toBe(3);
  expect((await api(route)).archivedAt).toBeDefined();
  expect((await api('/projects')).data.some((x: { id: string }) => x.id === projectId)).toBe(false);
  await toggle('projects', projectId, false);
  expect(await count('datasets')).toBe(0);
  await toggle('datasets', d.id, false);
  await toggle('experiments', id, false);
  expect(await count('experiments')).toBe(3);
  expect(await count('datasets')).toBe(1);
  await api('/membership', { kind: 'datasets', id: d.id, projectId: null }, {}, 200);
  expect(await count('datasets')).toBe(0);
  await api('/membership', { kind: 'datasets', id: d.id, projectId }, {}, 200);
  expect(await count('datasets')).toBe(1);
  await api('/experiments?includeArchived=maybe', undefined, {}, 400);
});

test('one runtime owns the run and its declared final tool receives a real supervisor response', async () => {
  const { run, path } = await launch();
  const binding = {
    executionId: randomUUID(),
    kind: 'agent',
    target: 'example',
    provider: 'local',
    model: 'baseline',
    finalTool: 'finish',
  };
  const h = { 'x-evals-host': randomUUID() };
  await api(run + '/start', binding, {}, 400);
  await api(run + '/start', binding, { ...h, 'x-client-uid': 'b' }, 404);
  const starts = await Promise.all(
    [h, { 'x-evals-host': randomUUID() }].map(async (headers) => {
      const response = await fetch(base + run + '/start', {
        method: 'POST',
        headers: {
          ...headers,
          'x-api-key': host,
          'x-client-uid': 'a',
          'content-type': 'application/json',
        },
        body: JSON.stringify(binding),
      });
      return { headers, status: response.status };
    }),
  );
  expect(starts.map((s) => s.status).sort()).toEqual([201, 409]);
  const bound = starts.find((s) => s.status === 201)!.headers;
  const last = { ...text, calls: [{ id: 'call', tool: 'finish', args: {} }] };
  await api(run + '/turns', last, {}, 403);
  await api(run + '/turns', last, { 'x-evals-host': randomUUID() }, 403);
  await api(
    run + '/turns',
    { ...last, calls: [{ id: 'call', tool: 'other', args: {} }] },
    bound,
    400,
  );
  await api(run + '/turns', last, bound);
  const lease = await api(path + '/leases', { owner: 'qa' });
  const supervisor = { 'x-evals-lease': lease.leaseId };
  const e = await api(path + '/events/next', undefined, supervisor);
  await api(
    path + '/events/' + e.id + '/responses',
    { ...decision, replies: [{ id: 'call', output: 'done', source: 'synthetic', evidence: [] }] },
    supervisor,
    200,
  );
  expect((await api(run + '/turns/close/output')).replies[0].output).toBe('done');
  expect((await api(path + '/events/next', undefined, supervisor)).kind).toBe('run_result');
  const stored = await api(path);
  expect(stored.runs[0].host).toMatchObject(binding);
  expect(JSON.stringify(stored).includes(bound['x-evals-host'])).toBe(false);
});

test('versioned catalogs are scoped, paginated, searchable without changing run state and replayable', async () => {
  const body = {
    name: 'Directory',
    version: '1',
    initiallyLoaded: [],
    tools: [
      { name: 'find_contact', description: 'Search by email', inputSchema: { type: 'object' } },
      { name: 'find_company', description: 'Search by domain' },
    ],
  };
  const headers = { 'idempotency-key': randomUUID() };
  const draft = { name: plan.name, catalog: { ...body, mode: 'replay' } };
  const owned = await api('/experiments/drafts', draft, headers);
  const c = owned.catalog;
  expect((await api('/experiments/drafts', draft, headers)).id).toBe(owned.id);
  const other = await api('/experiments/drafts', draft, { 'idempotency-key': randomUUID() });
  expect(other.catalog.id).not.toBe(c.id);
  const route = '/experiments/' + owned.id + '/catalog/query';
  await api('/catalogs', undefined, {}, 404);
  await api('/catalogs', body, {}, 404);
  const query = (args: object) => api(route, args, {}, 200);
  expect((await query({ op: 'summary' })).totalTools).toBe(2);
  const page = await query({ op: 'search', query: 'find', page: 2, limit: 1 });
  expect(page.tools).toEqual([body.tools[1]]);
  expect((await query({ op: 'search', query: 'email' })).tools[0]).not.toHaveProperty(
    'inputSchema',
  );
  expect((await query({ op: 'describe', names: ['find_contact'] })).tools[0]).toEqual(
    body.tools[0],
  );
  await api(route, { op: 'summary' }, { 'x-client-uid': 'b' }, 404);
  await api(route, { op: 'summary' }, { 'x-api-key': host }, 403);
  await api(route, { op: 'search', limit: 500 }, {}, 400);
  const recorded = {
    tool: 'lookup',
    args: { query: 'email' },
    output: { tools: 'find_contact' },
    control: { kind: 'search', names: ['find_contact'], source: 'recorded' },
  };
  const d = await api('/datasets', {
    ...data,
    references: [{ id: 'a', steps: [recorded] }],
  });
  const create = { ...plan, datasetId: d.id, draftId: owned.id };
  await api('/experiments', create, { 'idempotency-key': randomUUID() }, 400);
  const e = await api('/experiments', create, headers);
  expect((await api('/experiments', create, headers)).id).toBe(e.id);
  expect(e.id).toBe(owned.id);
  expect(e.catalogSnapshot).toBeUndefined();
  await api('/experiments', { ...create, repetitions: 2 }, headers, 409);
  const path = '/experiments/' + e.id,
    runId = e.runs[0].id,
    run = path + '/runs/' + runId;
  expect((await api(run + '/catalog')).searches[0].output).toEqual(recorded.output);
  const h = { 'x-evals-lease': (await api(path + '/leases', { owner: 'test' })).leaseId };
  const control = {
    kind: 'load',
    names: ['find_contact'],
    source: 'native',
    output: { loaded: ['find_contact'] },
  };
  const turn = {
    ...text,
    final: false,
    id: 'load',
    catalogId: c.id,
    visibleTools: ['discover', 'load'],
    calls: [{ id: 'call', tool: 'load', args: {}, control }],
  };
  await api(run + '/turns', turn);
  await api(run + '/turns', turn);
  const selected = { runId, turn: 1 };
  expect((await query({ ...selected, op: 'state' })).loaded).not.toContain('find_contact');
  expect((await query({ ...selected, op: 'replay', referenceId: 'a' })).searches[0].output).toEqual(
    recorded.output,
  );
  const ctx = await api(run + '/context', undefined, h);
  expect(ctx.referenceContexts).toEqual([{ id: 'a' }]);
  expect(ctx.run.readSteps).toEqual([]);
  const event = await api(path + '/events/next', undefined, h);
  await api(
    path + '/events/' + event.id + '/responses',
    { ...decision, replies: [{ id: 'call', output: { loaded: ['invented'] } }] },
    h,
    200,
  );
  expect((await api(run + '/turns/load/output')).replies[0].output).toEqual(control.output);
  await api(run + '/turns', { ...text, seq: 2 });
  expect((await query({ ...selected, op: 'state', turn: 2 })).loaded).toContain('find_contact');
  const client = await mcp({ 'x-api-key': key, 'x-client-uid': 'a' });
  try {
    expect(
      (
        await invoke(client, 'query_catalog', {
          experimentId: e.id,
          query: { op: 'search', query: 'email' },
        })
      ).total,
    ).toBe(1);
  } finally {
    await client.close();
  }
});

test('private catalog queries are restricted to the leased case and fetched on demand internally', async () => {
  const tool = {
    name: 'find_contact',
    inputSchema: { type: 'object', description: 'schema-marker' },
  };
  const catalog = {
    mode: 'dynamic',
    name: 'Contact',
    version: '1',
    initiallyLoaded: [],
    tools: [tool, { name: 'unrelated_marker' }],
  };
  const d = await api('/datasets', { ...data, references: [{ id: 'a', steps: [] }] });
  const create = async (mode: string) =>
    api(
      '/experiments',
      {
        ...plan,
        mode,
        datasetId: d.id,
        catalog,
        toolSubsets: [{ caseId: 'one', tools: ['find_contact'] }],
      },
      { 'idempotency-key': randomUUID() },
    );
  const e = await create('external');
  const auth = { 'x-api-key': supervisorKey };
  const input = { runId: e.runs[0].id, op: 'search', query: '' };
  const route = '/experiments/' + e.id + '/catalog/query';
  await api(route, input, auth, 409);
  const { leaseId } = await api('/experiments/' + e.id + '/leases', { owner: 'supervisor' }, auth);
  const headers = { ...auth, 'x-evals-lease': leaseId };
  expect((await api(route, input, headers, 200)).tools).toEqual([{ name: 'find_contact' }]);
  await api(route, { op: 'summary' }, headers, 403);
  const other = await create('external');
  await api(
    '/experiments/' + other.id + '/catalog/query',
    { ...input, runId: other.runs[0].id },
    headers,
    409,
  );
  const internal = await create('internal');
  const path = '/experiments/' + internal.id;
  await api(path + '/runs/' + internal.runs[0].id + '/turns', text);
  for (let i = 0; i < 100; i++) {
    const current = await api(path);
    if (current.status === 'completed') {
      expect(catalogPackets).toHaveLength(4);
      expect(catalogPackets.join('')).not.toContain('unrelated_marker');
      expect(catalogPackets[0]).not.toContain('find_contact');
      expect(catalogPackets[1]).toContain('find_contact');
      expect(catalogPackets[1]).not.toContain('schema-marker');
      expect(catalogPackets[2]).toContain('schema-marker');
      expect(catalogPackets[3]).not.toContain('schema-marker');
      expect(current.catalogLookups).toBeUndefined();
      return;
    }
    await delay(150);
  }
  throw Error('Internal catalog lookup did not finish');
});

test('one agent catalog with distinct subsets across repetitions, including no tools', async () => {
  const d = await api('/datasets', data);
  const catalog = {
    name: 'Agent',
    version: '1',
    mode: 'dynamic',
    initiallyLoaded: ['a', 'b'],
    tools: [{ name: 'a' }, { name: 'b' }],
    target: { kind: 'agent', target: 'original' },
  };
  const subset = { caseId: 'one', repetition: 1, tools: ['a'] };
  const body = {
    ...plan,
    repetitions: 3,
    datasetId: d.id,
    catalog,
    toolSubsets: [subset, { caseId: 'one', repetition: 2, tools: [] }],
  };
  const token = { 'idempotency-key': randomUUID() };
  for (const rules of [
    [subset, subset],
    [{ ...subset, tools: ['unknown'] }],
    [{ ...subset, repetition: 4 }],
  ]) {
    await api('/experiments', { ...body, toolSubsets: rules }, token, 400);
  }
  const e = await api('/experiments', body, token);
  const base = '/experiments/' + e.id;
  const route = base + '/catalog/query';
  expect(e.runs.map((r: { toolCount: number }) => r.toolCount)).toEqual([1, 0, 2]);
  expect((await api(route, { op: 'summary' }, {}, 200)).totalTools).toBe(2);
  for (const [i, names] of [['a'], [], ['a', 'b']].entries()) {
    const runId = e.runs[i].id;
    const allowed = await api(base + '/runs/' + runId + '/catalog');
    expect(allowed.initiallyLoaded).toEqual(names);
    expect(
      (await api(route, { op: 'search', runId }, {}, 200)).tools.map(
        (t: { name: string }) => t.name,
      ),
    ).toEqual(names);
  }
  const runId = e.runs[0].id;
  await api(route, { op: 'describe', runId, names: ['b'] }, {}, 404);
  await api(base + '/runs/' + runId + '/turns', { ...text, visibleTools: ['b'] }, {}, 409);
  await api(base + '/runs/' + runId + '/turns', { ...text, catalogId: 'external' }, {}, 409);
  const { target, mode, ...snapshot } = catalog;
  expect(e.catalog.mode).toBe(mode);
  const historical = await api(route, { op: 'state', runId, turn: 1, referenceId: 'a' }, {}, 200);
  expect(historical.initialToolsKnown).toBe(true);
  expect(historical.loaded).toEqual(['lookup', 'create']);
  const resolve = base + '/runs/' + runId + '/catalog/resolve';
  await api(resolve, { target: { kind: 'agent', target: 'another' }, snapshot }, {}, 409);
  expect(
    (
      await api(resolve, {
        target,
        snapshot: { ...snapshot, tools: [{ name: 'b' }], initiallyLoaded: ['b'] },
      })
    ).tools,
  ).toEqual([]);
  expect((await api(route, { op: 'summary', runId }, {}, 200)).totalTools).toBe(0);
  expect((await api(route, { op: 'summary' }, {}, 200)).totalTools).toBe(2);
});

test('native auto-capture belongs to one target, retains the first snapshot and narrows each run', async () => {
  const dataset = await api('/datasets', data);
  const req = { ...plan, repetitions: 2, datasetId: dataset.id };
  const headers = { 'idempotency-key': randomUUID() };
  const e = await api('/experiments', req, headers);
  const [first, second] = e.runs;
  const path = '/experiments/' + e.id;
  const target = { kind: 'assistant', target: 'fixture' };
  const snapshot = {
    name: 'Auto',
    version: '1',
    initiallyLoaded: ['a'],
    tools: [{ name: 'a' }, { name: 'b' }],
  };
  const resolve = (id: string) => path + '/runs/' + id + '/catalog/resolve';
  const captured = await api(resolve(first.id), { target, snapshot }, { 'x-api-key': host });
  expect(captured.tools).toEqual(snapshot.tools);
  const current = await api('/experiments', req, headers);
  expect(current.catalog.id).toBe(captured.id);
  expect(current.catalogTarget).toEqual(target);
  expect(current).not.toHaveProperty('catalogSnapshot');
  const reduced = await api(resolve(second.id), {
    target,
    snapshot: { ...snapshot, initiallyLoaded: [], tools: [{ name: 'b' }, { name: 'new' }] },
  });
  expect(reduced.id).toBe(captured.id);
  expect(reduced.tools).toEqual([{ name: 'b' }]);
  expect(reduced.initiallyLoaded).toEqual([]);
  const auth = { 'x-evals-host': randomUUID() };
  await api(
    path + '/runs/' + second.id + '/start',
    {
      executionId: 'host',
      kind: 'assistant',
      target: 'wrong',
      provider: 'fixture',
      model: 'fixture',
    },
    auth,
    409,
  );
  expect((await api(path + '/catalog/query', { op: 'summary' }, {}, 200)).totalTools).toBe(2);
});

test('supervisor drafts an input and the host receives the frozen value for each model', async () => {
  const instructions = { instructions: 'A question', examples: ['An example'] };
  await api('/inputs/generate', instructions, { 'x-api-key': host }, 403);
  await api('/inputs/generate', { instructions: 'invalid' }, {}, 502);
  await api('/inputs/generate', { ...instructions, endpoint: 'other' }, {}, 400);
  const draft = await api('/inputs/generate', instructions, { 'x-api-key': supervisorKey }, 200);
  expect(draft).toMatchObject({
    input: { question: 'Order status?' },
    inputSource: { kind: 'synthetic' },
    costUsd: 0.01,
  });
  const reference = {
    ...data.cases[0],
    input: 'x'.repeat(2150000),
    inputSource: { kind: 'reference', referenceId: 'a' },
    inputPreview: 'short',
    title: 'Find an order',
    expectations: [{ id: 'lookup', text: 'Read the order first' }],
  };
  const sample = {
    ...data.cases[0],
    id: 'new',
    input: draft.input,
    inputSource: draft.inputSource,
  };
  const d = await api('/datasets', { ...data, cases: [reference, sample] });
  const experiment = await api(
    '/experiments',
    { ...plan, models: ['one', 'two'], datasetId: d.id },
    { 'idempotency-key': randomUUID() },
  );
  const path = '/experiments/' + experiment.id;
  const lease = await api(path + '/leases', { owner: 'supervisor' });
  expect(experiment.runs).toHaveLength(4);
  for (const r of experiment.runs) {
    const run = path + '/runs/' + r.id;
    const c = r.caseId === 'new' ? sample : reference;
    expect(await api(run + '/input')).toEqual({
      supportsEndOnWait: true,
      model: r.model,
      input: c.input,
    });
    const ctx = await api(run + '/context', undefined, { 'x-evals-lease': lease.leaseId });
    expect(ctx.inputSource).toEqual(c.inputSource);
    expect(ctx.input).toEqual(c.input);
    expect(ctx.title).toEqual(r.caseId === 'new' ? undefined : reference.title);
    expect(ctx.expectations).toEqual(r.caseId === 'new' ? undefined : reference.expectations);
    expect(ctx.inputPreview).toEqual(r.caseId === 'new' ? undefined : 'short');
  }
  await api('/datasets/' + d.id, undefined, { 'x-client-uid': 'b' }, 404);
});

test('host history is separate from turns, evidence and scores, including legacy recovery', async () => {
  const initialContext = [
    { role: 'assistant', source: 'recorded', text: 'Checking' },
    { role: 'tool', source: 'synthetic', tool: 'read', args: { id: 4 }, output: null },
  ];
  for (const input of [initialContext, [], undefined]) {
    const { path, run } = await launch();
    const binding = {
      executionId: randomUUID(),
      kind: 'assistant',
      target: 'local',
      provider: 'demo',
      model: 'baseline',
    };
    const headers = { 'x-evals-host': randomUUID() };
    const recovery = run + '/initial-context';
    await api(
      run + '/start',
      {
        ...binding,
        initialContext: [{ role: 'tool', source: 'synthetic', tool: 'read', args: {} }],
      },
      headers,
      400,
    );
    await api(run + '/start', { ...binding, initialContext: input }, headers);
    await api(recovery, { initialContext }, headers, 409);
    const { leaseId } = await api(path + '/leases', { owner: 'qa' });
    const lease = { 'x-evals-lease': leaseId };
    const ctx = await api(run + '/context', undefined, lease);
    expect(ctx.run.host.initialContext).toEqual(input);
    expect(ctx.run.turns).toEqual([]);
    expect(ctx.run.readSteps).toEqual([]);
    await api(run + '/turns', text, headers);
    for (const kind of ['turn', 'run_result', 'experiment_result']) {
      const current = await api(path + '/events/next', undefined, lease);
      expect(current.kind).toBe(kind);
      await api(
        path + '/events/' + current.id + '/responses',
        kind === 'turn' ? decision : result,
        lease,
        200,
      );
    }
    const before = await api(path);
    await api(recovery, { initialContext }, { 'x-evals-host': randomUUID() }, 403);
    await api(recovery, { initialContext }, { ...headers, 'x-client-uid': 'b' }, 404);
    if (input !== undefined) {
      await api(recovery, { initialContext }, headers, 409);
    } else {
      const receipt = await api(recovery, { initialContext }, headers);
      expect(receipt.contextRecoveredAt).toBeTruthy();
      expect(await api(recovery, { initialContext }, headers)).toEqual(receipt);
      await api(recovery, { initialContext: [] }, headers, 409);
      const after = await api(path);
      expect(after.runs[0].host).toMatchObject({ ...receipt, initialContext });
      expect(after.runs[0].turns).toEqual(before.runs[0].turns);
      expect(after.balance).toEqual(before.balance);
      expect(after.results).toEqual(before.results);
    }
  }
});

test('immutable dataset versions keep origin, isolate workspaces, reject stale writes and retry safely', async () => {
  const origin = { system: 'example', kind: 'agent', id: 'a', name: 'Test' };
  const root = await api('/datasets', { ...data, origin });
  expect(root).toMatchObject({ seriesId: root.id, version: 1, origin });
  const body = { ...data, parentId: root.id, name: 'Updated' };
  await api('/datasets', body, { 'x-client-uid': 'b' }, 404);
  await api('/datasets', { ...body, origin: { ...origin, id: 'b' } }, {}, 409);
  const [v2, retry] = await Promise.all([api('/datasets', body), api('/datasets', body)]);
  expect(retry).toEqual(v2);
  expect(v2).toMatchObject({ seriesId: root.id, version: 2, parentId: root.id, origin });
  await api('/datasets', { ...body, name: 'Stale' }, {}, 409);
  const v3 = await api('/datasets', { ...body, parentId: v2.id, name: 'Next' });
  expect(v3).toMatchObject({ seriesId: root.id, version: 3, parentId: v2.id, origin });
  expect(await api('/datasets/' + root.id)).toEqual(root);
  expect((await api('/datasets')).data).toEqual(
    expect.arrayContaining([
      expect.objectContaining({ id: v2.id, seriesId: root.id, version: 2, origin }),
    ]),
  );
});
