import assert from 'node:assert/strict';
import { test } from 'node:test';
import { responseAt, sameResponse, resultRows } from '../src/lib/responseComparison.ts';
import type { Experiment, Run, Verdict } from '../src/api.ts';
import {
  comparisonQuery,
  firstTurnComparison,
  measuredRun,
  pairRuns,
} from '../src/lib/comparison.ts';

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

test('show each last response, leaving a gap for a turn only one model reached', () => {
  const short = run('base', 1, 'pass');
  const long = run('other', 1, 'pass', [1, 2, 3]);
  assert.equal(responseAt(short)?.seq, 1);
  assert.equal(responseAt(long)?.seq, 3);
  assert.equal(responseAt(long, 2)?.seq, 2);
  assert.equal(responseAt(short, 2), undefined);
  assert.equal(sameResponse(responseAt(short, 2), responseAt(long, 2)), false);
});

test('compare model messages and ordered calls independently of IDs, replies and verdicts', () => {
  const a = run('base', 1, 'pass').turns[0];
  const b = run('other', 1, 'fail').turns[0];
  a.calls = [{ id: 'one', tool: 'find', args: { a: 1, b: 2 } }];
  b.calls = [{ id: 'two', tool: 'find', args: { b: 2, a: 1 } }];
  assert.equal(sameResponse(a, b), true);
  assert.equal(sameResponse(a, { ...b, text: 'Different' }), false);
  assert.equal(sameResponse(a, { ...b, calls: [] }), false);
  b.calls[0].args = { b: 2 };
  assert.equal(sameResponse(a, b), false);
  assert.equal(
    sameResponse(
      { ...a, calls: [...a.calls, ...b.calls] },
      { ...b, calls: [...b.calls, ...a.calls] },
    ),
    false,
  );
});

test('compare dynamic result fields with absent values, nulls and nested content', () => {
  const rows = resultRows(
    { a: null, b: [{ k: 1, j: 0 }], c: [1, 2], toString: false },
    { b: [{ j: 0, k: 1 }], c: [2, 1], d: 0 },
  );
  assert.deepEqual(
    rows.filter((r) => r.changed).map((r) => r.key),
    ['a', 'c', 'toString', 'd'],
  );
  assert.deepEqual(rows[0].values, [null, undefined]);
  assert.deepEqual(rows[3].values, [false, undefined]);
  assert.deepEqual(resultRows(undefined, {}), []);
});

test('run detail compares the matching repetition from either side and respects archives', () => {
  const models = ['base', 'candidate A'];
  const experiment = {
    models,
    runs: models.flatMap((m) => [1, 2].map((n) => run(m, n, 'pass'))),
    balance: { metrics: models.map((model) => ({ model, runs: 2 })) },
  } as Experiment;
  const query = comparisonQuery(experiment, 'base2');
  assert.equal(new URLSearchParams(query).get('compare'), 'candidate A2');
  assert.equal(query, comparisonQuery(experiment, 'candidate A2'));
  experiment.runs[3].archivedAt = 'now';
  assert.equal(comparisonQuery(experiment, 'base2'), undefined);
  assert.equal(comparisonQuery({ ...experiment, balance: undefined }, 'base1'), undefined);
});
