import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Run } from '../src/api.ts';
import {
  changes,
  countVerdicts,
  runUsage,
  savings,
  versionsOf,
} from '../src/lib/evaluation.ts';
import { formatCost, formatDuration, formatMetric } from '../src/lib/format.ts';

const usage = {
  inputTokens: 100,
  cachedTokens: 40,
  outputTokens: 10,
  costUsd: 0.01,
  latencyMs: 500,
};
const turn = { id: 't', seq: 1, text: '', calls: [], final: false };
const run = (turns: Run['turns']): Run => ({
  id: 'r',
  caseId: 'c',
  model: 'm',
  repetition: 1,
  status: 'completed',
  state: {},
  turns,
});

test('usage totals tell when a turn was not measured', () => {
  const total = runUsage(run([{ ...turn, usage }, { ...turn, usage }, turn]));
  assert.equal(total.inputTokens, 200);
  assert.equal(total.latencyMs, 1000);
  assert.equal(total.measured, 2);
  assert.equal(total.turns, 3);
});

test('turns without a decision are pending', () => {
  const decision = { verdict: 'fail' as const, observation: 'x', replies: [] };
  assert.deepEqual(countVerdicts([run([{ ...turn, decision }, turn])]), {
    pass: 0,
    review: 0,
    fail: 1,
    pending: 1,
  });
});

test('versions are filtered by scope and sorted newest first', () => {
  const version = (scope: string, number: number) => ({
    scope,
    version: number,
    value: {},
    author: 'a',
    createdAt: '',
    reason: '',
  });
  const found = versionsOf(
    [version('r', 1), version('experiment', 1), version('r', 2)],
    'r',
  );
  assert.deepEqual(
    found.map((item) => item.version),
    [2, 1],
  );
});

test('changes lists added, removed and edited fields', () => {
  assert.deepEqual(
    changes(
      { score: 4, notes: { a: 1, b: 2 }, list: [1], same: null },
      { score: 3, notes: { a: 1, c: 5 }, list: [1, 2], same: null },
    ),
    [
      { path: 'score', before: 4, after: 3 },
      { path: 'notes.b', before: 2, after: undefined },
      { path: 'notes.c', before: undefined, after: 5 },
      { path: 'list', before: [1], after: [1, 2] },
    ],
  );
});

test('unknown values are never shown as zero', () => {
  assert.equal(savings(null, 1), null);
  assert.equal(savings(0, 1), null);
  assert.equal(savings(2, 1), 50);
  assert.equal(formatCost(null), '—');
  assert.equal(formatCost(0), '$0.00');
  assert.equal(formatDuration(1234), '1.2 s');
  assert.equal(formatMetric('passRate', 66.6667), '66.7%');
  assert.equal(formatMetric('costUsd', null), '—');
});
