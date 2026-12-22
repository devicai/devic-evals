import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  booleanPaths,
  datasetProblems,
  fromDataset,
  newToken,
  orderModels,
  schemaProblem,
  toCriterion,
  toDataset,
  valueProblem,
} from '../src/lib/drafts.ts';

const dataset = {
  name: 'Synthetic',
  cases: [
    { id: 'a', input: 'Hello', plan: { goal: 'x' }, referenceIds: ['r'] },
    { id: 'b', input: '', plan: null, referenceIds: [] },
    { id: 'c', input: '123', plan: 123, referenceIds: [] },
  ],
  references: [
    { id: 'r', steps: [{ tool: 't', args: {}, output: 'plain text' }] },
  ],
};

test('a dataset survives the trip through the form', () => {
  assert.deepEqual(toDataset(fromDataset(dataset)), dataset);
});

test('valid datasets have no problems', () => {
  assert.deepEqual(datasetProblems(dataset), []);
});

test('each problem of a dataset says where it is', () => {
  const problems = datasetProblems({
    name: ' ',
    extra: 1,
    cases: [
      { id: 'a', input: 1, plan: 1, referenceIds: ['nope'] },
      { id: 'a', input: 1, referenceIds: [] },
      null,
    ],
    references: [{ id: 'r', steps: [{ tool: '', args: 1 }] }],
  }).join('\n');
  for (const expected of [
    /unknown fields: extra/,
    /"name" must be/,
    /Case 1 uses unknown references: nope/,
    /Case 2 needs "plan"/,
    /Case 3 must be an object/,
    /Case ID "a" is repeated/,
    /Reference 1, step 1 needs "output"/,
    /Reference 1, step 1 needs a tool name/,
  ]) {
    assert.match(problems, expected);
  }
  assert.equal(datasetProblems([]).length, 1);
  assert.match(datasetProblems({}).join(), /needs "cases"/);
});

test('datasets over the request limit are rejected', () => {
  const big = {
    ...dataset,
    cases: [{ ...dataset.cases[0], input: 'ñ'.repeat(1024 * 1024) }],
  };
  assert.deepEqual(datasetProblems(big), []);
  big.cases[0].input = 'ñ'.repeat(6 * 1024 * 1024);
  assert.match(datasetProblems(big).join(), /12 MiB/);
});

test('values are checked according to their format', () => {
  assert.equal(valueProblem({ format: 'text', text: '{' }), undefined);
  assert.match(valueProblem({ format: 'json', text: '{' }), /not valid JSON/);
  assert.equal(valueProblem({ format: 'json', text: 'null' }), undefined);
  assert.equal(valueProblem({ format: 'text', text: ' ' }), 'Enter a value');
  assert.equal(valueProblem(undefined), 'Enter a value');
});

test('schemas must describe an object', () => {
  assert.equal(schemaProblem('{"type":"object"}'), undefined);
  assert.match(schemaProblem('{"type":"array"}'), /"type": "object"/);
  assert.match(schemaProblem(''), /not valid JSON/);
});

test('yes/no fields are found as JSON Pointers', () => {
  const schema = {
    type: 'object',
    properties: {
      correct: { type: 'boolean' },
      notes: { type: 'string' },
      checks: {
        type: 'object',
        properties: { 'a/b~c': { type: 'boolean' } },
      },
    },
  };
  assert.deepEqual(booleanPaths(JSON.stringify(schema)), [
    '/correct',
    '/checks/a~1b~0c',
  ]);
  assert.deepEqual(booleanPaths('{'), []);
});

test('the baseline goes first and the rest keep their order', () => {
  assert.deepEqual(orderModels(['a', 'b', 'c'], 'c'), ['c', 'a', 'b']);
  assert.deepEqual(orderModels(['a', 'b'], 'gone'), ['a', 'b']);
});

test('criteria only carry the fields that apply', () => {
  const base = { name: 'n', op: '>=', value: 1 };
  assert.deepEqual(
    toCriterion({
      ...base,
      metric: 'passRate',
      path: '/left-over',
      model: undefined,
      severity: 'block',
    }),
    { ...base, metric: 'passRate' },
  );
  assert.deepEqual(
    toCriterion({ ...base, metric: 'resultRate', path: '/x', severity: 'warn' }),
    { ...base, metric: 'resultRate', path: '/x', severity: 'warn' },
  );
});

test('tokens are different and fit in a header', () => {
  assert.match(newToken(), /^[0-9a-f]{32}$/);
  assert.notEqual(newToken(), newToken());
});

test('copy and form editing preserve historical prompts, schemas and empty catalogs', () => {
  for (const tools of [[], [{ name: 'unused', description: 'An alternative', inputSchema: { type: 'object' } }]]) {
    const value = { ...dataset, references: [{ ...dataset.references[0], systemPrompt: 'Instructions'.repeat(60), availableTools: tools }] };
    assert.deepEqual(datasetProblems(value), []);
    assert.deepEqual(toDataset(fromDataset(value)), value);
  }
  for (const invalid of [{ systemPrompt: 0 }, { availableTools: ['x'] }, { availableTools: [{name:'x'}, {name:'x'}] }]) {
    assert.ok(datasetProblems({ ...dataset, references: [{ ...dataset.references[0], ...invalid }] }).length);
  }
});

test('preserves original and generated inputs independently of supporting evidence', () => {
  const reference = { kind: 'reference' as const, referenceId: 'r', sha256: 'f'.repeat(64) };
  const generated = { kind: 'synthetic' as const, generator: 'Local' };
  const d = {
    ...dataset,
    cases: [
      { ...dataset.cases[0], inputSource: reference, inputPreview: 'Short' },
      { ...dataset.cases[0], id: 'v', input: { question: 'New' }, inputSource: generated },
    ],
  };
  assert.deepEqual(datasetProblems(d), []);
  assert.deepEqual(toDataset(fromDataset(d)), d);
  for (const inputSource of [
    { ...reference, referenceId: 'gone' },
    { ...generated, referenceId: 'r' },
    { kind: 'wrong' },
  ]) {
    assert.ok(datasetProblems({ ...d, cases: [{ ...d.cases[0], inputSource }] }).length);
  }
});

test('case titles and unique expectations survive editing and JSON import', () => {
  const point = { id: 'check', text: 'Read the order first' };
  const data = { ...dataset, cases: [{ ...dataset.cases[0], title: 'Order', expectations: [point] }] };
  assert.deepEqual(datasetProblems(data), []);
  assert.deepEqual(toDataset(fromDataset(data)), data);
  for (const expectations of [[point, point], [null], {}, [{ ...point, text: ' ' }]]) {
    assert.ok(datasetProblems({ ...data, cases: [{ ...data.cases[0], expectations }] }).length);
  }
});
