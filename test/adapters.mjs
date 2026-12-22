// End-to-end fixture. Runs on the disposable local API with no provider credentials.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { createHost } from '../examples/host.mjs';
import { fromReplies, toTurn } from '../cli/src/adapters.js';

const baseUrl = process.env.EVALS_API_URL;
assert.equal(new URL(baseUrl).hostname, '127.0.0.1');
const env = { ...process.env };
function cli(args, body) {
  return JSON.parse(
    execFileSync(process.execPath, ['cli/bin/devic-evals.js', ...args], {
      env,
      input: typeof body === 'string' ? body : JSON.stringify(body ?? {}),
      timeout: 10000,
      encoding: 'utf8',
    }),
  );
}
const fixture = (name) => readFileSync('examples/traces/' + name, 'utf8');
const dataset = cli(
  ['adapt', 'dataset', '--from', 'opentraces', '--jsonl'],
  fixture('opentraces.jsonl'),
);
const reference = dataset.references[0];
dataset.cases[0].plan = { expected: 'Shelf 1.', source: dataset.cases[0].plan.source };
const saved = cli(['freeze'], dataset);
const schema = { type: 'object' };
const exp = cli(['launch', randomUUID()], {
  name: 'External host test',
  mode: 'external',
  datasetId: saved.id,
  repetitions: 1,
  models: ['original'],
  contextVariants: [
    {
      id: 'summary',
      compaction: { enabled: true, triggerTokens: 5000, unit: 'exchange', keepRecentTurns: 1 },
    },
  ],
  runSchema: schema,
  experimentSchema: schema,
  criteria: [{ name: 'Activated', metric: 'compactions', op: '>=', value: 1 }],
});
const id = exp.id,
  runId = exp.runs[0].id;
const host = createHost({ baseUrl, experimentId: id, runId, timeoutMs: 8000 });
const { input, contextVariant } = await host.input();
assert.equal(input, dataset.cases[0].input);
assert.deepEqual(contextVariant, exp.contextVariants[0]);
await host.start({
  executionId: randomUUID(),
  kind: 'agent',
  target: 'books',
  model: 'fixture',
  provider: 'local',
  setup: {
    systemPrompt: reference.systemPrompt,
    reasoningEffort: null,
    contextVariant,
    fixedTools: [{ name: 'lookup' }],
  },
});
env.EVALS_LEASE_ID = cli(['claim', id, '--owner', 'adapter-test']).leaseId;
const next = () => cli(['next', id, '--wait', '3']);
const respond = (event, body) => cli(['respond', id, event.id], body);
async function exchange(turn, replies) {
  const done = host.exchange(turn);
  // Let the host submit the message before blocking this process on CLI calls.
  const event = await (async () => {
    for (let i = 0; i < 60; i++) {
      await new Promise((resolve) => setTimeout(resolve, 50));
      const current = cli(['next', id, '--wait', '0']);
      if (current.status === 'pending') return current;
    }
    throw Error('Missing turn');
  })();
  assert.equal(event.turn.id, turn.id);
  if (replies.length) {
    const evidence = cli(['evidence', id, runId], { tool: 'lookup' }).steps[0];
    assert.deepEqual(evidence.args, turn.calls[0].args);
    replies[0].evidence = [evidence.id];
  }
  respond(event, { verdict: 'pass', observation: 'Only for supervisor', replies });
  return fromReplies(await done, 'langchain');
}
const step = toTurn(
  {
    type: 'ai',
    data: { content: '', tool_calls: [{ id: 'new-a', name: 'lookup', args: { title: 'A' } }] },
    contextReport: { beforeTokens: 100, afterTokens: 100, offloadedMessages: 0 },
    usage: { inputTokens: 100, cachedTokens: 0, outputTokens: 20, latencyMs: 12, costUsd: 0.001 },
  },
  { from: 'langchain', seq: 1 },
);
assert.deepEqual(await exchange(step, [{ id: 'new-a', output: 'Shelf 1' }]), [
  { type: 'tool', data: { tool_call_id: 'new-a', content: 'Shelf 1' } },
]);
const final = cli(
  [
    'adapt',
    'turn',
    '--from',
    'custom',
    '--map',
    'examples/traces/turn-map.json',
    '--seq',
    '2',
    '--final',
  ],
  fixture('turn.json'),
);
assert.deepEqual(await exchange(final, []), []);
const leased = cli(['context', id, runId]);
assert.equal(leased.run.turns[1].usage.costUsd, 0.003);
const exported = cli(['adapt', 'transcript', '--to', 'opentraces'], leased);
assert.equal(exported.steps.at(-1).content, 'Shelf 1.');
assert.ok(!JSON.stringify(exported).includes('Only for supervisor'));
for (const kind of ['run_result', 'experiment_result']) {
  const event = next();
  assert.equal(event.kind, kind);
  respond(event, { value: { synthetic: true } });
}
const { balance } = cli(['results', id]);
assert.equal(balance.metrics[0].costUsd, 0.004);
assert.equal(balance.approved, true);
cli(['release', id]);
console.log('Portable host, reference evidence, compaction billing and transcript OK');
