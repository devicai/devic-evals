// Exercise the published demo host and the supervisor CLI against a local test service.
import { spawn, execFileSync } from 'node:child_process';
import { createInterface } from 'node:readline';
import { once } from 'node:events';
import assert from 'node:assert/strict';

const url = new URL(process.env.EVALS_API_URL);
assert.equal(url.hostname, '127.0.0.1');
const host = spawn(process.execPath, ['examples/demo.mjs'], {
  stdio: ['ignore', 'pipe', 'inherit'],
  timeout: 30000,
});
const exit = once(host, 'exit');
const lines = createInterface({ input: host.stdout });
const env = { ...process.env };
function cli(args, body) {
  return JSON.parse(
    execFileSync(process.execPath, ['cli/bin/devic-evals.js', ...args], {
      env,
      input: body ? JSON.stringify(body) : '',
      timeout: 8000,
      encoding: 'utf8',
    }),
  );
}
try {
  const { value } = await lines[Symbol.asyncIterator]().next();
  const { experimentId: id, runId } = JSON.parse(value);
  env.EVALS_LEASE_ID = cli(['claim', id, '--owner', 'example-test']).leaseId;
  const next = () => cli(['next', id, '--wait', '3']);
  const supervisorUsage = {
    inputTokens: 4,
    cachedTokens: 1,
    outputTokens: 2,
    costUsd: 0.01,
    latencyMs: 1,
  };
  const answer = (event, replies, patch) =>
    cli(['respond', id, event.id], {
      supervisorUsage,
      verdict: 'pass',
      observation: 'Matches the synthetic example.',
      replies,
      patch,
    });
  const create = next();
  assert.equal(create.turn.calls[0].tool, 'create');
  const { steps } = cli(['evidence', id, runId], { referenceId: 'sample' });
  assert.equal(steps.length, 2);
  const object = { id: 'tmp-42' };
  answer(create, [{ id: 'c1', output: object, evidence: [steps[0].id] }], object);
  const lookup = next();
  assert.deepEqual(lookup.turn.calls[0].args, object);
  assert.deepEqual(cli(['context', id, runId]).run.state, object);
  answer(lookup, [{ id: 'c2', output: { state: 'open' }, evidence: [steps[1].id] }]);
  const final = next();
  assert.equal(final.turn.text, 'State: open');
  answer(final, []);
  for (const kind of ['run_result', 'experiment_result']) {
    const event = next();
    assert.equal(event.kind, kind);
    cli(['respond', id, event.id], {
      supervisorUsage,
      value: { summary: 'The executor reused the generated ID.', passed: true },
    });
  }
  assert.equal((await exit)[0], 0);
  const { balance, status, billing } = cli(['results', id]);
  assert.equal(status, 'completed');
  assert.equal(balance.approved, true);
  assert.equal(billing.combined.tokens, 72);
  assert.equal(billing.combined.costUsd, 0.05);
  assert.equal(billing.runs[runId].combined.cached, 10);
  assert.equal(balance.metrics[0].tokens, 42);
  assert.equal(balance.metrics[0].cachedTokens, 6);
  cli(['release', id]);
  console.log(
    'Demo passed. Two simulated calls, final message, run and experiment results verified.',
  );
} finally {
  if (host.exitCode === null) host.kill();
}
