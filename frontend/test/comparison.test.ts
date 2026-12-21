import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Run, Verdict } from '../src/api.ts';
import { firstTurnComparison, measuredRun, pairRuns } from '../src/lib/comparison.ts';

function run(
  model: string,
  repetition: number,
  verdict: Verdict,
  costs: (number | null)[] = [1],
): Run {
  return {
    id: model + repetition,
    caseId: 'case',
    model,
    repetition,
    state: {},
    status: 'completed',
    turns: costs.map((cost, i) => ({
      id: 't' + i,
      seq: i + 1,
      text: '',
      calls: [],
      final: i === costs.length - 1,
      usage:
        cost == null
          ? undefined
          : {
              inputTokens: 100 + i,
              cachedTokens: 25,
              outputTokens: 10,
              costUsd: cost,
              latencyMs: 200,
            },
      decision: { verdict: i === 0 ? verdict : 'pass', observation: '', replies: [] },
    })),
  };
}

test('match configurations by case and repetition regardless of order, counting review as non-pass', () => {
  const pairs = pairRuns(
    [
      run('b', 3, 'pass'),
      run('a', 1, 'pass'),
      run('a', 2, 'fail'),
      run('b', 1, 'review', [1, 1]),
      run('a', 3, 'pass'),
      run('a', 4, 'review'),
      run('b', 2, 'pass'),
      run('b', 4, 'fail'),
      run('c', 1, 'pass'),
    ],
    'a',
    'b',
  );
  assert.deepEqual(
    pairs.map((p) => p.change),
    ['regression', 'improvement', 'both', 'neither'],
  );
  assert.deepEqual(
    pairs.map((p) => p.candidate.run.repetition),
    [1, 2, 3, 4],
  );
});

test('fall back to the full overview for ambiguous, unmatched or unfinished runs', () => {
  const a = run('a', 1, 'pass');
  const b = run('b', 1, 'pass');
  for (const runs of [
    [a],
    [a, b, a, b],
    [a, { ...b, caseId: 'another' }],
    [a, { ...b, turns: [] }],
    [a, { ...b, status: 'cancelled' as const }],
    [a, run('b', 2, 'fail')],
  ]) {
    assert.deepEqual(pairRuns(runs, 'a', 'b'), []);
  }
  assert.deepEqual(pairRuns([a], 'a', 'a'), []);
});

test('compute a weighted first-turn share and compare against each entire baseline', () => {
  const pairs = pairRuns(
    [
      run('a', 1, 'pass', [1, 2]),
      run('b', 1, 'pass', [2, 1]),
      run('a', 2, 'pass', [1]),
      run('b', 2, 'pass', [3, 4]),
    ],
    'a',
    'b',
  );
  assert.deepEqual(firstTurnComparison(pairs), { share: 50, higher: 1 });
  assert.deepEqual(pairs[0].candidate.cumulative, [100, 201]);
  assert.equal(pairs[0].candidate.total?.cachedTokens, 50);
});

test('distinguish missing measurements from actual zero costs', () => {
  const zero = run('a', 1, 'pass', [0]);
  const partial = run('b', 1, 'pass', [1, null]);
  assert.equal(measuredRun(zero).total?.costUsd, 0);
  assert.equal(measuredRun(partial).total, null);
  assert.deepEqual(measuredRun(partial).cumulative, []);
  assert.equal(firstTurnComparison(pairRuns([zero, partial], 'a', 'b')), null);
  assert.equal(firstTurnComparison(pairRuns([zero, run('b', 1, 'pass', [0])], 'a', 'b')), null);
});
