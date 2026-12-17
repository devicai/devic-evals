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
  pinned = randomUUID();
let app: INestApplication, base: string, provider: Server;
const schema = {
  type: 'object',
  properties: { ok: { type: 'boolean' } },
  required: ['ok'],
  additionalProperties: false,
};
const data = {
  name: 'Fixtures',
  cases: [
    { id: 'one', input: 'Create a record', plan: { goal: 'Check the ID' }, referenceIds: ['a'] },
  ],
  references: [
    { id: 'a', steps: [{ tool: 'create', args: {}, output: { id: 123 } }] },
    { id: 'b', steps: [{ tool: 'hidden', args: {}, output: false }] },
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
beforeAll(async () => {
  provider = createServer(async (req, res) => {
    let raw = '';
    for await (const chunk of req) raw += chunk;
    const packet = JSON.parse(JSON.parse(raw).messages[1].content);
    packets.push(packet.event.kind);
    const answer =
      packet.event.kind !== 'turn'
        ? result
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
      database: {
        provider: 'mongodb',
        uri: 'mongodb://127.0.0.1:' + (process.env.TEST_MONGO_PORT ?? 27017) + '/' + dbName,
      },
      extensions: {
        properties: [
          {
            name: 'tenantId',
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
          { name: 'admin', key, roles: ['author', 'reader', 'supervisor', 'host'] },
          { name: 'host', key: host, roles: ['host'] },
          { name: 'pinned', key: pinned, roles: ['reader'], scope: { tenantId: 'a' } },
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
  const payload = await r.json();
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
  expect((await (await fetch(base + '/docs-json')).json()).paths).toBeDefined();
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
  expect((await api(run + '/context', undefined, h)).referenceIds).toEqual(['a']);
  const event = await api(path + '/events/next?wait=1', undefined, h);
  const url = path + '/events/' + event.id + '/responses';
  const answer = {
    ...decision,
    replies: [{ id: 'c1', output: { id: 456 }, assessment: { timing: 'ok' }, evidence: ['a:1'] }],
    patch: { id: 456 },
  };
  await api(url, answer, h, 400);
  await api(run + '/evidence', { referenceId: 'b' }, h, 404);
  expect((await api(run + '/evidence', { tool: 'create' }, h, 200)).steps[0].id).toBe('a:1');
  await api(url, decision, h, 400);
  const receipts = await Promise.all([api(url, answer, h, 200), api(url, answer, h, 200)]);
  expect(receipts.map((r) => r.status).sort()).toEqual(['accepted', 'duplicate']);
  await api(url, { ...answer, verdict: 'fail' }, h, 409);
  expect(await api(run + '/turns/t1/output')).toEqual({
    ready: true,
    replies: [{ id: 'c1', output: { id: 456 } }],
  });
  expect((await api(run + '/context', undefined, h)).run.state).toEqual({ id: 456 });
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
  const { leaseId } = await cli(['claim', e.id, '--owner', 'cli']);
  await api(run + '/turns', text);
  const event = await cli(['next', e.id], leaseId);
  await cli(['respond', e.id, event.id], leaseId, decision);
  expect((await api(run + '/turns/close/output')).ready).toBe(true);
  await api(path + '/cancel', {}, {}, 200);
});
