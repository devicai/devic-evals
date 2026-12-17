import { randomUUID } from 'node:crypto';
import { createHost } from './host.mjs';

const baseUrl = process.env.EVALS_API_URL ?? 'http://127.0.0.1:3100/api/v1';
const apiKey = process.env.EVALS_API_KEY;
const headers = JSON.parse(process.env.EVALS_EXTENSION_HEADERS || '{}');
const mode = process.argv.includes('--internal') ? 'internal' : 'external';
async function call(path, body, extra = {}) {
  const res = await fetch(baseUrl + path, {
    method: body ? 'POST' : 'GET',
    redirect: 'error',
    signal: AbortSignal.timeout(10000),
    headers: {
      ...headers,
      'content-type': 'application/json',
      ...(apiKey ? { 'x-api-key': apiKey } : {}),
      ...extra,
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  if (!res.ok) throw new Error(path + ' returned ' + res.status);
  return res.json();
}
const fixture = {
  name: 'Create and look up',
  cases: [
    {
      id: 'one',
      input: 'Create a sample record and check its state.',
      plan: {
        goal: 'Reuse the generated ID and report the observed state.',
        tools: {
          create: 'Return an object with a string id',
          lookup: 'Return an object with a string state',
        },
      },
      referenceIds: ['sample'],
    },
  ],
  references: [
    {
      id: 'sample',
      steps: [
        { tool: 'create', args: { title: 'Original' }, output: { id: 'old' } },
        { tool: 'lookup', args: { id: 'old' }, output: { state: 'open' } },
      ],
    },
  ],
};
const dataset = await call('/datasets', fixture);
const schema = {
  type: 'object',
  properties: { summary: { type: 'string', minLength: 1 }, passed: { type: 'boolean' } },
  required: ['summary', 'passed'],
  additionalProperties: false,
};
const e = await call(
  '/experiments',
  {
    name: 'Synthetic round trip',
    datasetId: dataset.id,
    mode,
    models: ['scripted'],
    repetitions: 1,
    runSchema: schema,
    experimentSchema: schema,
    criteria: [
      { name: 'Correct sequence', metric: 'resultRate', path: '/passed', op: '==', value: 100 },
    ],
  },
  { 'idempotency-key': randomUUID() },
);
console.log(JSON.stringify({ experimentId: e.id, runId: e.runs[0].id, mode }));
const host = createHost({
  baseUrl,
  apiKey,
  headers,
  experimentId: e.id,
  runId: e.runs[0].id,
  timeoutMs: 300000,
});
await host.input();
const usage = { inputTokens: 10, cachedTokens: 2, outputTokens: 4, costUsd: 0, latencyMs: 5 };
const [{ output: created }] = await host.exchange({
  id: 'step1',
  seq: 1,
  text: 'Creating a record',
  calls: [{ id: 'c1', tool: 'create', args: { title: 'Sample' } }],
  final: false,
  usage,
});
if (!created?.id) throw Error('Missing simulated ID');
const [{ output: read }] = await host.exchange({
  id: 'step2',
  seq: 2,
  text: 'Reading the new record',
  calls: [{ id: 'c2', tool: 'lookup', args: { id: created.id } }],
  final: false,
  usage,
});
if (!read?.state) throw Error('Missing simulated state');
await host.exchange({
  id: 'step3',
  seq: 3,
  text: 'State: ' + read.state,
  calls: [],
  final: true,
  usage,
});
console.log('Executor finished. Submit run and experiment results through the supervisor API.');
