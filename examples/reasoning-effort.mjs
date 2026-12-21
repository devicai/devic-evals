// A self-contained, synthetic comparison. No inference, paid APIs or live tools.
import { randomUUID } from 'node:crypto';
import assert from 'node:assert/strict';

const base = process.env.EVALS_API_URL ?? 'http://127.0.0.1:3100/api/v1';
const headers = JSON.parse(process.env.EVALS_EXTENSION_HEADERS || '{}');
async function api(path, body, extra) {
  const res = await fetch(base + path, {
    method: body ? 'POST' : 'GET',
    redirect: 'error',
    headers: {
      ...headers,
      'content-type': 'application/json',
      ...(process.env.EVALS_API_KEY ? { 'x-api-key': process.env.EVALS_API_KEY } : {}),
      ...extra,
    },
    body: body && JSON.stringify(body),
  });
  if (!res.ok) throw Error(path + ' returned ' + res.status);
  return res.json();
}

const systemPrompt =
  'Busca el contacto por su correo. Devuelve únicamente el identificador de la ficha encontrada. Si no hay coincidencias, indícalo sin inventar datos.';
const find = {
  name: 'find_contact_by_email',
  description: 'Busca una ficha por su correo exacto.',
  inputSchema: { type: 'object', properties: { email: { type: 'string' } }, required: ['email'] },
};
const fixedTools = [
  find,
  {
    name: 'discover_tools',
    description: 'Busca herramientas del catálogo.',
    inputSchema: { type: 'object', properties: { query: { type: 'string' } } },
  },
  {
    name: 'load_tools',
    description: 'Carga herramientas por nombre.',
    inputSchema: {
      type: 'object',
      properties: { names: { type: 'array', items: { type: 'string' } } },
    },
  },
];
const args = { email: 'demo@example.invalid' };
const output = { contactId: 'DEMO-17' };
const project = await api('/projects', {
  name: 'Demo · Contactos y objetivos (sintético)',
  target: { kind: 'agent', target: 'contacts-demo' },
  goals: {
    maxTotalCostUsd: 0.02,
    minPassRate: 95,
    maxMeanMessageLatencyMs: 2000,
    maxMeanRunDurationMs: 5000,
    maxMeanTokensPerRun: 2200,
  },
});
const dataset = await api('/datasets', {
  projectId: project.id,
  name: 'Demo · Contactos y razonamiento (sintético)',
  references: [
    {
      id: 'ref',
      systemPrompt,
      availableTools: fixedTools,
      steps: [{ tool: find.name, args, output }],
    },
  ],
  cases: [
    {
      id: 'lookup',
      input: 'Busca el identificador de demo@example.invalid',
      referenceIds: ['ref'],
      plan: { expected: 'DEMO-17', note: 'Synthetic charges for UI review only' },
    },
  ],
});
const schema = { type: 'object' };
const e = await api(
  '/experiments',
  {
    name: 'Demo · Objetivos y esfuerzo de razonamiento (sintético)',
    datasetId: dataset.id,
    mode: 'external',
    models: ['original'],
    reasoningEfforts: ['inherit', 'medium', 'low'],
    repetitions: 1,
    catalog: {
      name: 'Contactos',
      version: 'demo-1',
      mode: 'dynamic',
      initiallyLoaded: [find.name],
      tools: [
        find,
        { name: 'list_contacts', description: 'Lista las fichas del directorio.' },
        { name: 'find_contact_by_id', description: 'Busca una ficha por identificador.' },
      ],
    },
    runSchema: schema,
    experimentSchema: schema,
    criteria: [
      { name: 'Keep quality', metric: 'regressions', op: '==', value: 0 },
      { name: 'Lower cost', metric: 'savingsPct', op: '>=', value: 20 },
    ],
  },
  { 'idempotency-key': randomUUID() },
);
const path = '/experiments/' + e.id;
const { leaseId } = await api(path + '/leases', { owner: 'demo' });
const lease = { 'x-evals-lease': leaseId };
async function respond(body) {
  const event = await api(path + '/events/next', undefined, lease);
  await api(
    path + '/events/' + event.id + '/responses',
    {
      ...body,
      supervisorUsage: {
        inputTokens: 400,
        cachedTokens: 200,
        outputTokens: 60,
        costUsd: 0.0004,
        latencyMs: 300,
      },
    },
    lease,
  );
}
for (const run of e.runs) {
  const url = path + '/runs/' + run.id;
  const host = { 'x-evals-host': randomUUID() };
  const input = await api(url + '/input');
  const level = input.reasoningEffort === 'inherit' ? 'high' : input.reasoningEffort;
  const size = { high: 3, medium: 2, low: 1 }[level];
  await api(
    url + '/start',
    {
      executionId: randomUUID(),
      kind: 'agent',
      target: 'contacts-demo',
      provider: 'synthetic',
      model: 'demo-model',
      setup: {
        baseModel: 'demo-model',
        baseReasoningEffort: 'high',
        reasoningEffort: level,
        systemPrompt,
        fixedTools,
      },
    },
    host,
  );
  const usage = {
    inputTokens: 900,
    cachedTokens: 500,
    outputTokens: 140 * size,
    costUsd: 0.0007 + size * 0.0005,
    latencyMs: 350 + size * 210,
  };
  await api(
    url + '/turns',
    {
      id: 'lookup',
      seq: 1,
      text: '',
      final: false,
      calls: [{ id: 'c1', tool: find.name, args }],
      usage,
      visibleTools: fixedTools.map((t) => t.name),
    },
    host,
  );
  await api(url + '/evidence', { tool: find.name }, lease);
  await respond({
    verdict: 'pass',
    observation: 'Correo correcto.',
    replies: [{ id: 'c1', output, evidence: ['ref:1'] }],
  });
  await api(
    url + '/turns',
    { id: 'answer', seq: 2, text: output.contactId, final: true, calls: [], usage },
    host,
  );
  await respond({ verdict: 'pass', observation: 'El identificador coincide.', replies: [] });
  await respond({ value: { matched: true, simulated: true } });
}
await respond({
  value: {
    note: 'Métricas ficticias para explorar la interfaz. No se ha ejecutado un modelo real.',
  },
});
const saved = await api(path);
assert.equal(saved.projectId, project.id);
assert.deepEqual(saved.goals, project.goals);
assert.equal(saved.goalReport.status, 'missed');
assert.equal(saved.goalReport.checks.length, 5);
assert.equal(saved.goalReport.checks.find((c) => c.metric === 'maxMeanTokensPerRun').actual, 2360);
console.log('Project', project.id);
assert.equal(saved.balance.metrics.length, 3);
assert.equal(saved.balance.approved, true);
console.log(
  path,
  saved.runs.map((r) => r.id),
);
