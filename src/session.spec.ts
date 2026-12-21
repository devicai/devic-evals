import { dataset, experiment, turn, balance, checkValue } from './domain';
import { cancel, claim, lease, pending, respond, revise, output, view } from './session';
import { launchId } from './store';

const d = dataset({
  name: 'one',
  cases: [{ id: 'a', input: 1, plan: {}, referenceIds: [] }],
  references: [],
});
const s = {
  type: 'object',
  required: ['ok'],
  properties: { ok: { type: 'boolean' } },
  additionalProperties: false,
};
const plan = {
  datasetId: d.id,
  name: 'test',
  runSchema: s,
  experimentSchema: s,
  mode: 'external',
  models: ['a', 'b'],
  repetitions: 1,
  criteria: [
    { name: 'savings', metric: 'savingsPct', op: '>=', value: 50 },
    { name: 'no losses', metric: 'regressions', op: '==', value: 0 },
    { name: 'safety', metric: 'resultRate', path: '/ok', op: '==', value: 100 },
  ],
};
const message = { id: 'a', seq: 1, text: 'done', final: true, calls: [] };
const decision = { verdict: 'pass', observation: 'OK', replies: [] };
const value = { value: { ok: true } };
const fresh = () => experiment(plan, d, 'trial');

test('compare efforts of one model against the same case and repetition', () => {
  const request = {
    ...plan,
    models: ['original'],
    repetitions: 2,
    reasoningEfforts: ['high', 'low'],
    criteria: [
      { name: 'Cost', metric: 'savingsPct', op: '>=', value: 40 },
      { name: 'Quality', metric: 'regressions', op: '==', value: 0, reasoningEffort: 'low' },
    ],
  };
  const e = experiment(request, d, 'trial');
  expect(e.runs.map((r) => r.reasoningEffort)).toEqual(['high', 'low', 'high', 'low']);
  for (const [i, r] of e.runs.entries()) {
    const t = turn(r, {
      ...message,
      usage: {
        inputTokens: 10,
        outputTokens: 1,
        cachedTokens: 5,
        costUsd: i % 2 ? 1 : 2,
        latencyMs: i + 1,
      },
    });
    t.decision = { verdict: i === 3 ? 'fail' : 'pass', observation: 'checked', replies: [] };
    r.turns = [t];
  }
  expect(balance(e)).toMatchObject({
    approved: false,
    metrics: [
      { reasoningEffort: 'high', passRate: 100, runs: 2, costUsd: 4, cachedTokens: 10 },
      { reasoningEffort: 'low', passRate: 50, runs: 2, costUsd: 2, latencyP95Ms: 4 },
    ],
    checks: [
      { actual: 50, passed: true },
      { actual: 1, passed: false },
    ],
  });
  for (const bad of [[], null, ['low', 'low'], ['invalid'], ['high']])
    expect(() => experiment({ ...request, reasoningEfforts: bad }, d, 'bad')).toThrow();
  expect(() => experiment({ ...request, repetitions: 251 }, d, 'bad')).toThrow();
});

test('tenant-specific, stable launch IDs', () => {
  expect(launchId({ a: '1', b: '2' }, 'k')).toBe(launchId({ b: '2', a: '1' }, 'k'));
  expect(launchId({ a: '1' }, 'k')).not.toBe(launchId({ a: '2' }, 'k'));
});
test('reject invalid plans and missing references before launch', () => {
  expect(() =>
    dataset({
      name: 'bad',
      cases: [{ id: 'a', input: 1, plan: {}, referenceIds: ['unknown'] }],
      references: [],
    }),
  ).toThrow();
  for (const bad of [
    { models: ['a'] },
    { criteria: [{ name: 'test', metric: 'n/a', op: '==', value: 1 }] },
    { repetitions: 0 },
    { runSchema: { type: 'bad' } },
    { models: ['a', 'a'] },
  ])
    expect(() => experiment({ ...plan, ...bad }, d, 't')).toThrow();
});
test('expired lease cannot race a replacement or be read through snapshot', () => {
  const e = fresh();
  const first = claim(e, 'service', 'worker', 60000);
  expect(view(e)).not.toHaveProperty('lease');
  expect(() => lease(e, 'other', first.leaseId)).toThrow();
  e.lease!.expiresAt = new Date(0).toISOString();
  const next = claim(e, 'service', 'new', 60000);
  expect(() => lease(e, 'service', first.leaseId)).toThrow();
  expect(lease(e, 'service', next.leaseId).owner).toBe('new');
});
test('pairwise savings consider cached tokens once and cannot hide losses', () => {
  const e = fresh();
  for (const [i, r] of e.runs.entries()) {
    turn(r, {
      ...message,
      usage: {
        inputTokens: 20,
        cachedTokens: 15,
        outputTokens: 5,
        costUsd: i ? 0.01 : 0.04,
        latencyMs: 100,
      },
    });
    respond(e, pending(e)!.id, { ...decision, verdict: i ? 'fail' : 'pass' }, 'reviewer');
    respond(e, pending(e)!.id, value, 'reviewer');
  }
  expect(e.balance!.metrics[0]).toMatchObject({ tokens: 25, cachedTokens: 15 });
  expect(e.balance!.checks.map((x) => x.actual)).toEqual([75, 1, 100]);
  expect(e.balance!.approved).toBe(false);
  const id = pending(e)!.id;
  respond(e, id, value, 'reviewer');
  revise(e, 'experiment', { ...value, version: 1, reason: 'review' }, 'second');
  expect(respond(e, id, value, 'reviewer').status).toBe('duplicate');
  expect(e.results).toHaveLength(4);
});
test('no billed inference data means unknown, not zero', () => {
  const e = fresh();
  for (const r of e.runs) turn(r, message);
  expect(balance(e).checks[0].actual).toBeNull();
  expect(balance(e).approved).toBe(false);
  expect(() => checkValue(s, { ok: 'true' })).toThrow();
});
test('parallel replies are matched by ID. State stays per run, cancellation fences writes', () => {
  const e = fresh(),
    r = e.runs[0];
  const calls = ['a', 'b'].map((id) => ({ id, tool: 'create', args: {} }));
  const t = turn(r, { ...message, calls, final: false });
  const replies = ['b', 'a'].map((id) => ({ id, output: id }));
  expect(() =>
    respond(e, t.eventId, { ...decision, replies: [replies[0], replies[0]] }, 'agent'),
  ).toThrow();
  respond(e, t.eventId, { ...decision, replies, patch: { created: true } }, 'agent');
  expect(output(r, t.id).replies!.map((x) => x.id)).toEqual(['a', 'b']);
  expect(e.runs[1].state).toEqual({});
  cancel(e);
  expect(pending(e)).toBeUndefined();
  expect(() => output(r, t.id)).toThrow();
  expect(() => turn(r, { ...message, id: 'next', seq: 2 })).toThrow();
});
test('usage and sequence validation', () => {
  const r = fresh().runs[0];
  for (const invalid of [
    { seq: 2 },
    { usage: { cachedTokens: 2 } },
    { final: true, calls: [{ id: '1', args: {}, tool: 'a' }] },
  ])
    expect(() => turn(r, { ...message, ...invalid })).toThrow();
});

test('asynchronous validators cannot bypass result validation', () => {
  expect(() => checkValue({ ...s, $async: true }, {})).toThrow('synchronous');
});

test('historical tools distinguish unknown from no tools and reject invalid catalogs', () => {
  const freeze = (extra: object) =>
    dataset({
      name: 'reference',
      cases: [{ id: 'one', input: 'test', plan: {}, referenceIds: ['r'] }],
      references: [{ id: 'r', steps: [], ...extra }],
    }).references[0];
  expect(freeze({})).not.toHaveProperty('availableTools');
  expect(freeze({ availableTools: [] }).availableTools).toEqual([]);
  expect(freeze({ systemPrompt: '' }).systemPrompt).toBe('');
  for (const bad of [
    { systemPrompt: {} },
    { availableTools: null },
    { availableTools: [{}] },
    { availableTools: [{ name: 'a', credentials: {} }] },
    { availableTools: [{ name: 'a', inputSchema: [] }] },
    { availableTools: [{ name: 'a' }, { name: 'a' }] },
  ])
    expect(() => freeze(bad)).toThrow();
});
