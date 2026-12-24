import { externalResponse } from './billing';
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

test('compare context variants including the cost of the compactor exactly once', () => {
  const contextVariants = [
    { id: 'full' },
    {
      id: 'small',
      compaction: { enabled: true, triggerTokens: 5000, outputFormat: 'markdown' },
      offload: { enabled: true, keepTurns: 1, replacement: 'omit' },
    },
  ];
  const request = {
    ...plan,
    models: ['original'],
    reasoningEfforts: ['inherit', 'high'],
    contextVariants,
    repetitions: 2,
    criteria: [
      { name: 'Triggers', metric: 'compactions', op: '>=', value: 1, contextVariantId: 'small' },
      { name: 'Quality', metric: 'regressions', op: '==', value: 0, contextVariantId: 'small' },
      {
        name: 'Savings',
        metric: 'savingsPct',
        op: '>=',
        value: 25,
        contextVariantId: 'small',
        reasoningEffort: 'inherit',
      },
    ],
  };
  const e = experiment(request, d, 'trial');
  expect(e.runs).toHaveLength(8);
  const usage = { inputTokens: 40, outputTokens: 20, cachedTokens: 10, costUsd: 1, latencyMs: 5 };
  for (const [i, r] of e.runs.entries()) {
    const small = r.contextVariantId === 'small';
    const report = {
      beforeTokens: 5000,
      afterTokens: 200,
      offloadedMessages: small ? 3 : 0,
      ...(small ? { compaction: { status: 'applied', usage } } : {}),
    };
    const input = {
      ...message,
      contextReport: report,
      usage: small ? usage : { ...usage, costUsd: 4 },
    };
    const t = turn(r, input);
    t.decision = { ...decision, verdict: i === 7 ? 'fail' : 'pass' };
    expect(turn(r, input)).toEqual(t);
    expect(r.turns).toHaveLength(1);
  }
  expect(balance(e)).toMatchObject({
    approved: false,
    metrics: [
      { contextVariantId: 'full', costUsd: 8 },
      {
        contextVariantId: 'small',
        tokens: 240,
        costUsd: 4,
        compactions: 2,
        offloadTurns: 2,
        latencyP95Ms: 10,
      },
      { contextVariantId: 'full', reasoningEffort: 'high' },
      { contextVariantId: 'small', passRate: 50 },
    ],
    checks: [{ actual: 2 }, { actual: 1, passed: false }, { actual: 50, passed: true }],
  });
  const r = experiment(request, d, 'other').runs[1];
  expect(
    turn(r, {
      ...message,
      usage,
      contextReport: {
        beforeTokens: 10,
        afterTokens: 10,
        offloadedMessages: 0,
        compaction: { status: 'failed' },
      },
    }).usage,
  ).toBeUndefined();
  for (const bad of [
    [],
    [contextVariants[0], contextVariants[0]],
    [{ id: 'bad', offload: { enabled: true, keepTurns: 0, replacement: 'omit' } }],
    [{ id: 'bad', compaction: { enabled: true, triggerTokens: 10, outputFormat: 'exe' } }],
  ])
    expect(() => experiment({ ...request, contextVariants: bad }, d, 'bad')).toThrow();
  expect(() => experiment({ ...request, repetitions: 126 }, d, 'large')).toThrow();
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
  expect(output(r, t.id)).toEqual({ ready: true, replies: [replies[1], replies[0]] });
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

test('attribute supervisor inference to one provider and compare prompt additions', () => {
  const request = {
    ...plan,
    contextVariants: [{ id: 'base' }, { id: 'today', promptAppend: 'Verify the date.' }],
  };
  const e = experiment(request, d, 'trial');
  expect(e.runs).toHaveLength(4);
  expect(() =>
    experiment({ ...request, contextVariants: [{ id: 'empty', promptAppend: ' ' }] }, d, 'bad'),
  ).toThrow();
  const t = turn(e.runs[0], message);
  const response = {
    ...decision,
    supervisor: { provider: 'local', model: 'small' },
    supervisorUsage: {
      inputTokens: 9,
      cachedTokens: 2,
      outputTokens: 1,
      costUsd: 0.1,
      latencyMs: 5,
    },
  };
  externalResponse(e, t.eventId, response, 'judge');
  externalResponse(e, t.eventId, response, 'judge');
  expect(e.supervisorUsage).toHaveLength(1);
  expect(e.supervisorUsage[0]).toMatchObject(response.supervisor);
  expect(() =>
    externalResponse(
      e,
      t.eventId,
      { ...response, supervisor: { provider: 'local', model: 'other' } },
      'judge',
    ),
  ).toThrow();
});

test('a simulated wait records every reply and grades this run exactly once', () => {
  const e = fresh();
  const r = e.runs[0];
  const calls = ['one', 'two'].map((id) => ({ id, tool: 'custom', args: {} }));
  const request = { ...message, calls, final: false, canEndOnWait: true };
  const t = turn(r, request);
  const replies = calls.map(({ id }) => ({ id, output: { pending: true } }));
  const answer = {
    ...decision,
    verdict: 'review',
    endOnWait: true,
    patch: { pending: true },
    replies,
  };
  expect(() => respond(e, t.eventId, { ...answer, replies: replies.slice(1) }, 'agent')).toThrow();
  expect(() => respond(e, t.eventId, { ...answer, endOnWait: 'true' }, 'agent')).toThrow();
  expect(r.status).toBe('waiting');
  respond(e, t.eventId, answer, 'agent');
  const event = r.resultEvent!;
  expect(event).toBeTruthy();
  expect(turn(r, request)).toBe(t);
  expect(respond(e, t.eventId, answer, 'agent').status).toBe('duplicate');
  expect(r.resultEvent).toBe(event);
  expect(t.final).toBe(false);
  expect(r.status).toBe('grading');
  expect(r.state).toEqual({ pending: true });
  expect(output(r, t.id)).toEqual({ ready: true, endOnWait: true, replies });
  expect(() => turn(r, { ...message, seq: 2, id: 'later' })).toThrow();
  respond(e, event, value, 'agent');
  expect(r.status).toBe('completed');
  expect(e.runs[1].status).toBe('ready');
});

test('only an opted-in simulated turn may end on wait, never tool payloads', () => {
  const e = fresh();
  const call = { id: 'one', tool: 'custom', args: {} };
  const control = { kind: 'search', names: [], source: 'native', output: {} };
  const request = { ...message, final: false, calls: [call] };
  const replies = [{ id: call.id, output: { endOnWait: true } }];
  for (const r of e.runs) {
    expect(() => turn(r, { ...message, canEndOnWait: true })).toThrow();
    expect(() =>
      turn(r, { ...request, canEndOnWait: true, calls: [{ ...call, control }] }),
    ).toThrow();
    const t = turn(r, r === e.runs[0] ? request : { ...request, canEndOnWait: true });
    if (!t.canEndOnWait) {
      expect(() => turn(r, { ...request, canEndOnWait: true })).toThrow();
      expect(() =>
        respond(e, t.eventId, { ...decision, replies, endOnWait: true }, 'agent'),
      ).toThrow();
    }
    respond(e, t.eventId, { ...decision, replies }, 'agent');
    expect(output(r, t.id)).toEqual({ ready: true, replies });
    expect(r.status).toBe('ready');
  }
});
