import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { createServer } from 'node:http';
import { after, before, beforeEach, test } from 'node:test';
import { fileURLToPath } from 'node:url';

const BIN = fileURLToPath(new URL('../bin/devic-evals.js', import.meta.url));
const API_KEY = 'synthetic-api-key';
const LEASE = 'synthetic-lease';

let server;
let baseUrl;
let requests;
let answer;

before(async () => {
  server = createServer(async (req, res) => {
    const chunks = [];
    for await (const chunk of req) chunks.push(chunk);
    const raw = Buffer.concat(chunks).toString('utf8');
    requests.push({
      method: req.method,
      url: req.url,
      headers: req.headers,
      body: raw ? JSON.parse(raw) : undefined,
    });
    const { status = 200, json, text, headers = {}, delay = 0 } = Array.isArray(answer) ? answer.shift() : answer;
    if (delay) await new Promise((resolve) => setTimeout(resolve, delay));
    res.writeHead(status, { 'content-type': 'application/json', ...headers });
    res.end(text ?? JSON.stringify(json));
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  baseUrl = `http://127.0.0.1:${server.address().port}/api/v1`;
});

after(() => {
  server.closeAllConnections();
  server.close();
});

beforeEach(() => {
  requests = [];
  answer = { json: { ok: true } };
});

async function cli(args, { input, env = {} } = {}) {
  const child = spawn(process.execPath, [BIN, ...args], {
    env: {
      EVALS_API_URL: baseUrl,
      EVALS_API_KEY: API_KEY,
      EVALS_LEASE_ID: LEASE,
      ...env,
    },
  });
  let stdout = '';
  let stderr = '';
  child.stdout.setEncoding('utf8').on('data', (data) => (stdout += data));
  child.stderr.setEncoding('utf8').on('data', (data) => (stderr += data));
  child.stdin.on('error', () => {}); // The CLI may exit before reading stdin.
  child.stdin.end(
    input === undefined || typeof input === 'string' ? (input ?? '') : JSON.stringify(input),
  );
  const [code] = await once(child, 'close');
  return { code, stdout, stderr };
}

const errorOf = (result) => JSON.parse(result.stderr).error;

const decision = {
  verdict: 'pass',
  observation: 'Uses the right order',
  replies: [{ id: 'call/1', output: { total: 3 }, source: 'reference', evidence: ['step-1'] }],
  patch: { orders: { A: 'sent' }, draft: null },
};

test('project defaults, archive and listing commands work without a lease', async () => {
  const goals = { maxTotalCostUsd: 0.03, minPassRate: 92 };
  const steps = [
    [['create-project'], 'POST', '/projects', { name: 'Demo', goals }],
    [['project', 'p'], 'GET', '/projects/p'],
    [['set-goals', 'p'], 'PUT', '/projects/p/goals', goals],
    [
      ['list', 'datasets', '--project', 'p', '--include-archived'],
      'GET',
      '/datasets?projectId=p&includeArchived=true',
    ],
    [
      ['assign', 'datasets', 'd', 'none'],
      'POST',
      '/membership',
      undefined,
      { kind: 'datasets', id: 'd', projectId: null },
    ],
    [['list', 'runs', '--experiment', 'e'], 'GET', '/experiments/e/runs'],
    [
      ['archive', 'runs', 'r', '--experiment', 'e'],
      'POST',
      '/archive',
      undefined,
      { kind: 'runs', id: 'r', experimentId: 'e', archived: true },
    ],
    [
      ['restore', 'projects', 'p'],
      'POST',
      '/archive',
      undefined,
      { kind: 'projects', id: 'p', archived: false },
    ],
  ];
  for (const [args, method, path, input, expected = input] of steps) {
    const result = await cli(args, { input });
    assert.equal(result.code, 0, result.stderr);
    const req = requests.at(-1);
    assert.equal(req.method, method);
    assert.equal(req.url, '/api/v1' + path);
    assert.deepEqual(req.body, expected);
    assert.equal(req.headers['x-evals-lease'], undefined);
  }
  assert.notEqual((await cli(['archive', 'runs', 'r'])).code, 0);
  assert.equal(requests.length, steps.length);
});

const routes = [
  ['renew', ['renew', 'exp'], 'POST', '/experiments/exp/leases/renew'],
  ['release', ['release', 'exp'], 'POST', '/experiments/exp/leases/release'],
  ['next', ['next', 'exp'], 'GET', '/experiments/exp/events/next?wait=10'],
  ['next with wait', ['next', 'exp', '--wait', '0'], 'GET', '/experiments/exp/events/next?wait=0'],
  ['context', ['context', 'exp', 'run'], 'GET', '/experiments/exp/runs/run/context'],
  [
    'evidence',
    ['evidence', 'exp', 'run'],
    'POST',
    '/experiments/exp/runs/run/evidence',
    { tool: 'get_order', query: 'envío' },
  ],
  [
    'respond to a turn',
    ['respond', 'exp', 'event'],
    'POST',
    '/experiments/exp/events/event/responses',
    decision,
  ],
  [
    'respond to a text turn',
    ['respond', 'exp', 'event'],
    'POST',
    '/experiments/exp/events/event/responses',
    { verdict: 'review', observation: 'Check the tone', replies: [] },
  ],
  [
    'respond with a result',
    ['respond', 'exp', 'event'],
    'POST',
    '/experiments/exp/events/event/responses',
    { value: { score: 4 } },
  ],
  ['results', ['results', 'exp'], 'GET', '/experiments/exp/results'],
  [
    'revise',
    ['revise', 'exp', 'run'],
    'PUT',
    '/experiments/exp/results/run',
    { version: 1, value: { score: 3 }, reason: 'Missed a step' },
  ],
];

for (const [name, args, method, path, input] of routes) {
  test(`${name} sends the agreed request`, async () => {
    answer = { json: { received: name } };
    const result = await cli(args, { input });
    assert.equal(result.code, 0, result.stderr);
    assert.deepEqual(JSON.parse(result.stdout), { received: name });
    assert.equal(requests.length, 1);
    assert.equal(requests[0].method, method);
    assert.equal(requests[0].url, `/api/v1${path}`);
    assert.deepEqual(requests[0].body, input);
    assert.equal(requests[0].headers['x-api-key'], API_KEY);
    assert.equal(requests[0].headers['x-evals-lease'], LEASE);
  });
}

test('claim works without a lease and does not send an old one', async () => {
  answer = { status: 201, json: { leaseId: 'new', expiresAt: '2030-01-01' } };
  const result = await cli(['claim', 'exp', '--owner', 'codex']);
  assert.equal(result.code, 0, result.stderr);
  assert.equal(JSON.parse(result.stdout).leaseId, 'new');
  assert.equal(requests[0].url, '/api/v1/experiments/exp/leases');
  assert.deepEqual(requests[0].body, { owner: 'codex' });
  assert.equal(requests[0].headers['x-evals-lease'], undefined);
});

test('claim --format env quotes values for the shell', async () => {
  answer = { json: { leaseId: "a'$(id)", expiresAt: '2030-01-01' } };
  const result = await cli(['claim', 'exp', '--owner', 'x', '--format', 'env']);
  assert.equal(
    result.stdout,
    "EVALS_LEASE_ID='a'\\''$(id)'\nEVALS_LEASE_EXPIRES_AT='2030-01-01'\n",
  );
});

test('opaque identifiers are encoded', async () => {
  await cli(['context', 'a/b?c', 'run #ñ']);
  assert.equal(requests[0].url, '/api/v1/experiments/a%2Fb%3Fc/runs/run%20%23%C3%B1/context');
});

test('extension headers are sent but cannot replace the credentials', async () => {
  const ok = await cli(['results', 'exp'], {
    env: { EVALS_EXTENSION_HEADERS: '{"x-client-uid":"synthetic"}' },
  });
  assert.equal(ok.code, 0);
  assert.equal(requests[0].headers['x-client-uid'], 'synthetic');
  const bad = await cli(['results', 'exp'], {
    env: { EVALS_EXTENSION_HEADERS: '{"X-Api-Key":"other"}' },
  });
  assert.equal(bad.code, 2);
  assert.equal(requests.length, 1);
});

test('API errors keep the status and message and hide secrets', async () => {
  answer = { status: 409, json: { message: ['Wrong version', `key ${API_KEY}`] } };
  const result = await cli(['results', 'exp']);
  assert.equal(result.code, 1);
  assert.equal(result.stdout, '');
  assert.deepEqual(errorOf(result), {
    code: 'api',
    status: 409,
    message: 'Wrong version; key [redacted]',
  });
});

test('errors without JSON still report the status', async () => {
  answer = { status: 502, text: '<html>' };
  const error = errorOf(await cli(['results', 'exp']));
  assert.equal(error.status, 502);
  assert.match(error.message, /HTTP 502/);
});

test('a successful answer that is not JSON is not accepted', async () => {
  answer = { text: '<html>' };
  const result = await cli(['results', 'exp']);
  assert.equal(result.code, 3);
  assert.equal(errorOf(result).code, 'invalid_response');
});

test('an empty successful answer is valid', async () => {
  answer = { status: 204, text: '' };
  const result = await cli(['release', 'exp']);
  assert.equal(result.code, 0);
  assert.deepEqual(JSON.parse(result.stdout), { ok: true });
});

test('timeouts and connection failures use exit code 3', async () => {
  answer = { json: {}, delay: 3000 };
  const slow = await cli(['results', 'exp', '--timeout', '1']);
  assert.equal(slow.code, 3);
  assert.equal(errorOf(slow).code, 'timeout');
  const closed = await cli(['results', 'exp'], {
    env: { EVALS_API_URL: 'http://127.0.0.1:1/api/v1' },
  });
  assert.equal(closed.code, 3);
  assert.equal(errorOf(closed).code, 'network');
});

test('next waits longer than the requested long poll', async () => {
  answer = { json: { status: 'idle' }, delay: 1500 };
  const result = await cli(['next', 'exp', '--wait', '1', '--timeout', '1']);
  assert.equal(result.code, 0, result.stderr);
});

test('redirects are refused so credentials stay with the API', async () => {
  answer = { status: 302, headers: { location: `${baseUrl}/other` }, text: '' };
  const result = await cli(['results', 'exp']);
  assert.equal(result.code, 3);
  assert.equal(requests.length, 1);
});

test('large answers are not cut when written to a pipe', async () => {
  answer = { json: { text: 'ñ'.repeat(2_000_000) } };
  const result = await cli(['results', 'exp']);
  assert.equal(JSON.parse(result.stdout).text.length, 2_000_000);
});

test('results can be read without a lease', async () => {
  const result = await cli(['results', 'exp'], { env: { EVALS_LEASE_ID: '' } });
  assert.equal(result.code, 0, result.stderr);
  assert.equal(requests[0].headers['x-evals-lease'], undefined);
});

test('supervising commands need a lease', async () => {
  const result = await cli(['next', 'exp'], { env: { EVALS_LEASE_ID: '' } });
  assert.equal(result.code, 2);
  assert.match(errorOf(result).message, /EVALS_LEASE_ID/);
  assert.equal(requests.length, 0);
});

test('secrets are not accepted as options nor printed back', async () => {
  for (const args of [
    ['results', 'exp', '--api-key=top-secret'],
    ['results', 'exp', '--lease', 'top-secret'],
    ['results', 'exp', 'top-secret'],
    ['top-secret'],
  ]) {
    const result = await cli(args);
    assert.equal(result.code, 2);
    assert.doesNotMatch(result.stderr + result.stdout, /top-secret/);
  }
  assert.equal(requests.length, 0);
});

const invalid = [
  ['no stdin', ['respond', 'e', 'v'], ''],
  ['an array', ['respond', 'e', 'v'], []],
  ['an unknown verdict', ['respond', 'e', 'v'], { ...decision, verdict: 'ok' }],
  ['no replies', ['respond', 'e', 'v'], { verdict: 'pass', observation: 'ok' }],
  ['no observation', ['respond', 'e', 'v'], { ...decision, observation: ' ' }],
  ['a state change without calls', ['respond', 'e', 'v'], { ...decision, replies: [] }],
  [
    'repeated replies',
    ['respond', 'e', 'v'],
    { ...decision, replies: [decision.replies[0], decision.replies[0]] },
  ],
  ['a reply without backing evidence', ['respond', 'e', 'v'], { ...decision, replies: [{ id: 'a', output: 1, source: 'reference', evidence: [] }] }],
  ['a reply without output', ['respond', 'e', 'v'], { ...decision, replies: [{ id: 'a' }] }],
  ['a decision mixed with a result', ['respond', 'e', 'v'], { ...decision, value: {} }],
  ['a misspelled field', ['evidence', 'e', 'r'], { refrenceId: 'x' }],
  ['a revision without reason', ['revise', 'e', 'r'], { version: 1, value: {} }],
  ['a long wait', ['next', 'e', '--wait', '26'], undefined],
  ['a claim without owner', ['claim', 'e'], undefined],
  ['a path traversal', ['results', '..'], undefined],
];

for (const [name, args, input] of invalid) {
  test(`${name} is rejected before any request`, async () => {
    const result = await cli(args, { input });
    assert.equal(result.code, 2, result.stderr);
    assert.equal(errorOf(result).code, 'usage');
    assert.equal(requests.length, 0);
  });
}

test('help works without configuration', async () => {
  const result = await cli(['help'], { env: { EVALS_API_URL: 'nonsense' } });
  assert.equal(result.code, 0);
  assert.match(result.stdout, /claim <experimentId>/);
});

test('an author can freeze, launch and inspect without leaking a supervisor lease', async () => {
  for (const [args, path, input] of [
    [['freeze'], 'datasets', { name: 'test', cases: [], references: [] }],
    [['launch', 'launch-key'], 'experiments', { datasetId: 'test' }],
    [['inspect', 'e'], 'experiments/e'],
    [['dataset', 'd'], 'datasets/d'],
  ]) {
    const res = await cli(args, { input });
    assert.equal(res.code, 0, res.stderr);
    const req = requests.at(-1);
    assert.equal(req.url, '/api/v1/' + path);
    assert.equal(req.method, input ? 'POST' : 'GET');
    assert.equal(req.headers['x-evals-lease'], undefined);
    assert.equal(req.headers['idempotency-key'], args[0] === 'launch' ? 'launch-key' : undefined);
    assert.deepEqual(req.body, input);
  }
});

function sourceFixture() {
  const snapshot = {
    id: 'exp', datasetId: 'data', runs: [
      { id: 'run', caseId: 'case', turns: [
        { seq: 1, decision: { replies: [
          { id: 'a', output: { n: 1 }, evidence: ['ref:a:2'] },
          { id: 'b', output: { n: 2 }, evidence: ['ref:a:2'] },
        ] } },
      ] },
    ],
  };
  const dataset = {
    id: 'data', name: 'snapshot', cases: [{ id: 'case', referenceIds: ['ref:a'] }],
    references: [
      { id: 'ref:a', systemPrompt: 'Read first', availableTools: [{ name: 'read' }], steps: [1, 2].map((n) => ({ tool: 'read', args: {}, output: { n } })) },
      { id: 'other', steps: [] },
    ],
  };
  return [{ json: snapshot }, { json: dataset }];
}

test('source follows a cited position with reader access and no lease', async () => {
  answer = sourceFixture();
  const result = await cli(['source', 'exp', 'run', 'ref:a:2', '--full']);
  assert.equal(result.code, 0);
  const value = JSON.parse(result.stdout);
  assert.deepEqual(requests.map((r) => r.url), ['/api/v1/experiments/exp', '/api/v1/datasets/data']);
  assert.ok(requests.every((r) => r.method === 'GET' && !r.headers['x-evals-lease']));
  assert.equal(value.referenceId, 'ref:a');
  assert.deepEqual(value.referenceContext, {
    id: 'ref:a', systemPrompt: 'Read first', availableTools: [{ name: 'read' }],
  });
  assert.equal(value.reference.steps.length, 2);
  assert.equal(value.recordedStep.output.n, 2);
  assert.equal(value.datasetPath, '/datasets/data?evidence=ref%3Aa%3A2');
  assert.deepEqual(value.citations.map((c) => c.sameOutput), [false, true]);
});

test('source refuses uncited, noncanonical and out-of-case evidence', async () => {
  for (const id of ['ref:a:1', 'ref:a:02', 'ref:a:0', 'ref:a', 'ref:a:3']) {
    answer = sourceFixture();
    const res = await cli(['source', 'exp', 'run', id]);
    assert.equal(res.code, 2);
    assert.equal(res.stdout, '');
  }
  answer = sourceFixture();
  answer[1].json.cases[0].referenceIds = ['other'];
  const res = await cli(['source', 'exp', 'run', 'ref:a:2']);
  assert.equal(errorOf(res).code, 'missing_evidence');
  assert.equal(res.stdout, '');
});

test('source respects dataset access denial', async () => {
  answer = sourceFixture();
  answer[1] = { status: 403, json: { message: 'Forbidden' } };
  const res = await cli(['source', 'exp', 'run', 'ref:a:2']);
  assert.equal(res.code, 1);
  assert.equal(errorOf(res).status, 403);
  assert.equal(res.stdout, '');
});

test('catalog lookups use POST queries without exposing the lease during planning', async () => {
  const search = await cli([
    'catalog',
    'search',
    'fixture',
    '--query',
    'email lookup',
    '--limit',
    '3',
  ]);
  assert.equal(search.code, 0);
  assert.equal(requests[0].url, '/api/v1/experiments/fixture/catalog/query');
  assert.equal(requests[0].headers['x-evals-lease'], undefined);
  assert.deepEqual(requests[0].body, { op: 'search', query: 'email lookup', limit: 3 });
  const replay = await cli(['catalog', 'replay', 'fixture', '--run', 'r', '--turn', '3']);
  assert.equal(replay.code, 0);
  assert.equal(requests[1].headers['x-evals-lease'], LEASE);
  assert.deepEqual(requests[1].body, { op: 'replay', runId: 'r', turn: 3 });
});
