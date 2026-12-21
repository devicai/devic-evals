import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { ResultVersion, Run, Turn, Verdict } from '../src/api.ts';
import {
  caseMatrix,
  compactionEvent,
  checkScale,
  countOutcomes,
  coverage,
  findIssues,
  headline,
  measureRuns,
  outcomeOf,
  regressions,
  runDetails,
  runPath,
  runsPath,
  summarizeResults,
  toolLanes,
  verdictStrip,
} from '../src/lib/visual.ts';

const turn = (seq: number, verdict?: Verdict, extra: Partial<Turn> = {}): Turn => ({
  id: `t${seq}`,
  seq,
  text: '',
  calls: [],
  final: false,
  decision: verdict && { verdict, observation: `${verdict} ${seq}`, replies: [] },
  ...extra,
});
test('mark compaction before the right turn and distinguish attempts from offload or skips', () => {
  const history = { beforeTokens: 6100, afterTokens: 2180, offloadedMessages: 2 };
  assert.equal(compactionEvent(turn(1)), undefined);
  assert.equal(compactionEvent(turn(2, 'pass', { contextReport: history })), undefined);
  assert.equal(
    compactionEvent(turn(3, 'pass', { contextReport: { ...history, skip: 'below-threshold' } })),
    undefined,
  );
  for (const [status, title] of [
    ['applied', 'Context compacted'],
    ['failed', 'Compaction failed'],
    ['degraded', 'Compaction degraded'],
  ] as const) {
    const item = turn(4, 'pass', { contextReport: { ...history, compaction: { status } } });
    assert.deepEqual(compactionEvent(item), { title, status, timing: 'Before turn 4' });
  }
});

const run = (verdicts: (Verdict | undefined)[], extra: Partial<Run> = {}): Run => ({
  id: 'r',
  caseId: 'c',
  model: 'm',
  repetition: 1,
  status: 'completed',
  state: {},
  turns: verdicts.map((verdict, index) => turn(index + 1, verdict)),
  ...extra,
});
const result = (scope: string, value: ResultVersion['value'], version = 1): ResultVersion => ({
  scope,
  version,
  value,
  author: 'a',
  createdAt: '',
  reason: '',
});
const usage = {
  inputTokens: 100,
  cachedTokens: 40,
  outputTokens: 10,
  costUsd: 0.01,
  latencyMs: 500,
};

test('completed is not passed: one review or fail decides the run', () => {
  assert.equal(outcomeOf(run(['pass', 'pass'])), 'pass');
  assert.equal(outcomeOf(run(['pass', 'review'])), 'review');
  assert.equal(outcomeOf(run(['review', 'fail', 'pass'])), 'fail');
});

test('a run is not passed before it ends, and cancelling does not hide a failure', () => {
  assert.equal(outcomeOf(run(['pass'], { status: 'ready' })), 'pending');
  assert.equal(outcomeOf(run(['pass', undefined], { status: 'waiting' })), 'pending');
  assert.equal(outcomeOf(run([])), 'pending');
  assert.equal(outcomeOf(run(['fail', undefined], { status: 'waiting' })), 'fail');
  assert.equal(outcomeOf(run(['pass'], { status: 'cancelled' })), 'cancelled');
  assert.equal(outcomeOf(run(['fail'], { status: 'cancelled' })), 'fail');
});

test('the headline tells finished, partial, cancelled and empty experiments apart', () => {
  const ready = run([], { status: 'ready' });
  assert.equal(headline([]), 'This experiment has no runs');
  assert.equal(headline([ready]), 'No run has an outcome yet');
  assert.equal(headline([run([], { status: 'cancelled' })]), 'Every run was cancelled');
  assert.equal(headline([run(['pass'])]), 'The run passed every turn');
  assert.equal(headline([run(['pass']), run(['pass'])]), 'All 2 runs passed every turn');
  assert.equal(
    headline([run(['review']), run(['pass']), run(['review'])]),
    '1 of 3 runs passed every turn',
  );
  assert.equal(
    headline([ready, run(['pass']), run(['fail']), run(['review'])]),
    '1 passed so far, 1 failed, 1 to review',
  );
  assert.deepEqual(countOutcomes([ready, run(['pass'])]), {
    fail: 0,
    review: 0,
    pending: 1,
    cancelled: 0,
    pass: 1,
  });
});

test('coverage counts what exists, also with nothing to count', () => {
  const runs = [
    run(['pass', undefined], { id: 'a', status: 'waiting' }),
    run([], { id: 'b', turns: [turn(1, 'pass', { usage })] }),
  ];
  const results = [result('b', {}), result('b', {}, 2), result('experiment', {})];
  const counted = (list: ReturnType<typeof coverage>) =>
    list.map(({ key, done, total }) => `${key} ${done}/${total}`);
  assert.deepEqual(counted(coverage({ runs, results })), [
    'runs 1/2',
    'verdicts 2/3',
    'results 1/2',
    'usage 1/3',
  ]);
  assert.deepEqual(counted(coverage({ runs: [], results: [] })), [
    'runs 0/0',
    'verdicts 0/0',
    'results 0/0',
    'usage 0/0',
  ]);
});

test('issues start with failures and point at the turn that explains them', () => {
  const issues = findIssues([
    run(['pass'], { id: 'ok' }),
    run(['review', 'review'], { id: 'review' }),
    run(['review', 'pass', 'fail'], { id: 'fail' }),
  ]);
  assert.deepEqual(
    issues.map(({ run, outcome, turn, others }) => [run.id, outcome, turn.seq, others]),
    [
      ['fail', 'fail', 3, 1],
      ['review', 'review', 1, 1],
    ],
  );
});

test('a long strip keeps the most urgent verdict of each group', () => {
  const turns = Array.from({ length: 40 }, (_, index) =>
    turn(index + 1, index === 21 ? 'fail' : index === 20 ? 'review' : 'pass'),
  );
  const cells = verdictStrip(turns, 10);
  assert.equal(cells.length, 10);
  assert.deepEqual(cells[5], { verdict: 'fail', from: 21, to: 24 });
  assert.equal(cells.filter((cell) => cell.verdict === 'pass').length, 9);
  assert.equal(verdictStrip(turns.slice(0, 11), 10).at(-1).to, 11);
  assert.deepEqual(verdictStrip([]), []);
  assert.equal(verdictStrip([turn(1)])[0].verdict, 'pending');
});

test('the matrix keeps empty cells and sorts repetitions', () => {
  const rows = caseMatrix(
    [
      run(['pass'], { id: '2', repetition: 2 }),
      run(['fail'], { id: '1', repetition: 1 }),
      run(['pass'], { id: 'x', caseId: 'other', model: 'n' }),
    ],
    ['m', 'n'],
  );
  assert.deepEqual(
    rows.map((row) => row.cells.map((cell) => [cell.runs.map(({ id }) => id), cell.passed])),
    [
      [[['1', '2'], 1], [[], 0]],
      [[[], 0], [['x'], 1]],
    ],
  );
});

test('a regression needs a baseline that passed and a run that ended', () => {
  const found = regressions(
    [
      run(['pass'], { id: 'base' }),
      run(['review'], { id: 'worse', model: 'n' }),
      run(['fail'], { id: 'open', model: 'o', status: 'waiting' }),
      run(['fail'], { id: 'base-2', repetition: 2 }),
      run(['fail'], { id: 'same', model: 'n', repetition: 2 }),
    ],
    'm',
  );
  assert.deepEqual([...found], ['worse']);
});

test('tool lanes count calls by turn and tell which ones the host resolved', () => {
  const call = (id: string, tool: string, control = false) => ({
    id,
    tool,
    args: {},
    ...(control && {
      control: { kind: 'search' as const, names: [], source: 'native' as const, output: null },
    }),
  });
  const lanes = toolLanes([
    turn(1, 'pass', { calls: [call('a', 'find', true)] }),
    turn(2, 'pass', { calls: [call('b', 'read'), call('c', 'read')] }),
  ]);
  assert.deepEqual(lanes, [
    {
      tool: 'read',
      total: 2,
      turns: [
        { count: 0, hosted: false },
        { count: 2, callId: 'b', hosted: false },
      ],
    },
    {
      tool: 'find',
      total: 1,
      turns: [
        { count: 1, callId: 'a', hosted: true },
        { count: 0, hosted: false },
      ],
    },
  ]);
});

test('checks share one axis with zero, also with negative values', () => {
  assert.deepEqual(checkScale({ metric: 'passRate', value: 90 }, 50), {
    from: 0,
    to: 50,
    threshold: 90,
  });
  const negative = checkScale({ metric: 'savingsPct', value: 0 }, -20);
  assert.deepEqual(negative, { from: 0, to: 100, threshold: 100 });
  assert.equal(checkScale({ metric: 'costUsd', value: 1 }, null), null);
  assert.equal(checkScale({ metric: 'costUsd', value: 1 }, undefined), null);
  assert.equal(checkScale({ metric: 'regressions', value: 0 }, 0), null);
});

test('usage by run leaves out unknown runs, keeps zeros and marks partial ones', () => {
  const free = { ...usage, costUsd: 0 };
  const runs = [
    run(['pass'], { id: 'unknown' }),
    run([], { id: 'zero', turns: [turn(1, 'pass', { usage: free })] }),
    run([], { id: 'partial', turns: [turn(1, 'pass', { usage }), turn(2, 'pass')] }),
  ];
  assert.deepEqual(
    measureRuns(runs, 'costUsd').map(({ run, value, partial }) => [run.id, value, partial]),
    [
      ['partial', 0.01, true],
      ['zero', 0, false],
    ],
  );
  const [tokens] = measureRuns(runs, 'tokens');
  assert.deepEqual([tokens.value, tokens.cached], [110, 40]);
});

test('result fields are described without knowing the schema', () => {
  const runs = ['a', 'b', 'c', 'd'].map((id) => run(['pass'], { id }));
  const fields = summarizeResults(runs, [
    result('a', { ok: false, points: 0, level: 'high', notes: 'one', list: [1] }),
    result('a', { ok: true, points: 0, level: 'high', notes: 'one', list: [1] }, 2),
    result('b', { ok: false, points: 4, level: 'low', notes: 'two', list: [] }),
    result('c', { ok: true, points: 1, level: 'high', notes: 'three', extra: null }),
    result('experiment', { ok: false }),
  ]);
  assert.deepEqual(fields, [
    {
      field: 'ok',
      missing: 0,
      kind: 'values',
      values: [
        { label: 'Yes', count: 2 },
        { label: 'No', count: 1 },
      ],
    },
    { field: 'points', missing: 0, kind: 'range', min: 0, median: 1, max: 4, count: 3 },
    {
      field: 'level',
      missing: 0,
      kind: 'values',
      values: [
        { label: 'high', count: 2 },
        { label: 'low', count: 1 },
      ],
    },
  ]);
  assert.deepEqual(summarizeResults(runs, []), []);
});

test('links keep opaque identifiers intact', () => {
  assert.equal(runPath('e/1', 'r 1'), '/experiments/e%2F1/runs/r%201');
  const target = new URL(runPath('e', 'r', { turn: 2, call: 'a&b=c' }), 'http://localhost');
  assert.equal(target.searchParams.get('turn'), '2');
  assert.equal(target.searchParams.get('call'), 'a&b=c');
  const list = new URL(runsPath('e', { outcome: ['fail', 'review'] }), 'http://localhost');
  assert.equal(list.searchParams.get('tab'), 'runs');
  assert.deepEqual(list.searchParams.getAll('outcome'), ['fail', 'review']);
});

test('runs of one case are told apart by their tools when they are known', () => {
  assert.equal(runDetails(run([])), 'repetition 1');
  assert.equal(runDetails(run([], { toolCount: 1, repetition: 3 })), 'repetition 3 · 1 tool');
  assert.equal(runDetails(run([], { toolCount: 31 })), 'repetition 1 · 31 tools');
});
