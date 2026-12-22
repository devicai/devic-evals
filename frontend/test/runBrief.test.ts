import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Run, Turn, Verdict } from '../src/api.ts';
import { assessmentsFor, decisiveTurn, neighboringRun } from '../src/lib/runBrief.ts';

function turn(seq: number, verdict?: Verdict): Turn {
  return {
    seq,
    calls: [{ id: 'call ' + seq, tool: 'search', args: {} }],
    decision: verdict ? { verdict, observation: 'OK', replies: [] } : undefined,
    text: '',
    id: String(seq),
    final: false,
  };
}
const run: Run = {
  id: 'a',
  caseId: 'one',
  model: 'base',
  repetition: 2,
  status: 'completed',
  state: {},
  turns: [turn(1, 'review'), turn(2, 'fail'), turn(3, 'fail'), turn(4, 'pass')],
};
test('show the first most severe decision, last passing turn, or no verdict', () => {
  assert.equal(decisiveTurn(run)?.seq, 2);
  assert.equal(decisiveTurn({ ...run, turns: run.turns.slice(0, 1) })?.seq, 1);
  assert.equal(decisiveTurn({ ...run, turns: [turn(1, 'pass'), turn(2, 'pass')] })?.seq, 2);
  assert.equal(decisiveTurn({ ...run, turns: [] }), undefined);
  assert.equal(decisiveTurn({ ...run, turns: [turn(1)] }), undefined);
  assert.equal(decisiveTurn({ ...run, status: 'cancelled', turns: [turn(1, 'pass')] }), undefined);
});
test('only link evidence belonging to this turn and run', () => {
  const grades = assessmentsFor(run, [
    {
      id: 'read',
      status: 'unclear',
      note: 'Check again',
      evidence: [
        { turn: 1, call: 'call 1' },
        { turn: 2 },
        { turn: 3, call: 'call 1' },
        null,
        { turn: 42 },
      ],
    },
  ]);
  assert.deepEqual(grades.get('read'), {
    status: 'unclear',
    note: 'Check again',
    evidence: [
      { turn: 1, call: 'call 1', tool: 'search' },
      { turn: 2, call: undefined, tool: undefined },
    ],
    missingEvidence: true,
  });
  assert.equal(grades.get('write'), undefined);
});
test('ignore malformed or conflicting grades, never assume a pass', () => {
  const point = { id: 'a', status: 'met' };
  for (const value of [undefined, {}, [null], [point, point], [{ ...point, status: 'yes' }]])
    assert.equal(assessmentsFor(run, value).size, 0);
  assert.equal(assessmentsFor(run, [point]).get('a')?.status, 'met');
});
test('case navigation keeps configuration and repetition when present', () => {
  const next = { ...run, id: 'b', caseId: 'two' };
  const fallback = { ...next, id: 'c', model: 'other' };
  const first = { ...next, id: 'd', repetition: 1 };
  assert.equal(neighboringRun([fallback, first, next], run, 'two'), next);
  assert.equal(neighboringRun([fallback, first], run, 'two'), first);
  assert.equal(neighboringRun([fallback], run, 'two'), fallback);
});
