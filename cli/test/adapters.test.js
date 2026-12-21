import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import { fromReplies, toDataset, toTurn, transcript } from '../src/adapters.js';

const path = (name) => fileURLToPath(new URL('../../examples/traces/' + name, import.meta.url));
const file = (name) => JSON.parse(readFileSync(path(name), 'utf8'));
const lc = file('langchain.json'),
  ot = file('opentraces.jsonl');
const lang = { from: 'langchain' };
const trace = { from: 'opentraces' };
const cmd = (args, input) =>
  spawnSync(
    process.execPath,
    [fileURLToPath(new URL('../bin/devic-evals.js', import.meta.url)), 'adapt', ...args],
    {
      env: { EVALS_API_URL: 'not-a-url' },
      encoding: 'utf8',
      input: typeof input === 'string' ? input : JSON.stringify(input),
    },
  );
function ok(args, input) {
  const result = cmd(args, input);
  assert.equal(result.status, 0, result.stderr);
  return JSON.parse(result.stdout);
}

test('LangChain messages_to_dict and flat messages preserve call order, not result order', () => {
  const d = ok(['dataset', '--from', 'langchain', '--name', 'Books'], lc);
  assert.equal(d.name, 'Books');
  assert.equal(d.references[0].availableTools[0].inputSchema.type, 'object');
  assert.deepEqual(
    d.references[0].steps.map((s) => [s.args.title, s.output]),
    [
      ['A', 'Shelf 1'],
      ['B', 'Shelf 2'],
    ],
  );
  assert.equal(d.references[0].systemPrompt, lc.messages[0].data.content);
  assert.deepEqual(d.cases[0].referenceIds, ['books-1']);
  assert.equal(d.cases[0].input, lc.messages[1].data.content);
  assert.equal(d.cases[0].inputSource.kind, 'reference');
  assert.equal(d.cases[0].inputSource.referenceId, 'books-1');
  assert.match(d.cases[0].inputSource.sha256, /^[a-f0-9]{64}$/);
  assert.equal(d.cases[0].plan.needsReview, true);
  assert.deepEqual(d.cases[0].plan.source.turns[0].callIds, ['a', 'b']);
  const flat = lc.messages.map(({ type, data }) => ({ type, ...data }));
  assert.deepEqual(toDataset(flat, lang).references[0].steps, d.references[0].steps);
  assert.equal(toDataset(flat, lang).references[0].availableTools, undefined);
});

test('OpenTraces JSONL keeps trace IDs, prompts and call scopes without private fields', () => {
  const other = { ...ot, trace_id: 'other', steps: structuredClone(ot.steps) };
  other.steps[1].reasoning_content = 'private detail';
  other.steps[1].observations[0].content = 'Another output';
  const d = ok(
    ['dataset', '--from', 'opentraces', '--jsonl'],
    [ot, other].map((r) => JSON.stringify(r)).join('\n'),
  );
  assert.equal(d.references.length, 2);
  assert.equal(d.references[0].systemPrompt, ot.system_prompts.v1);
  assert.equal(d.references[0].id, ot.trace_id);
  assert.equal(d.references[1].steps[0].output, 'Another output');
  assert.ok(!JSON.stringify(d).includes('private detail'));
});

test('reject incomplete, ambiguous or orphaned evidence without leaking trace contents', () => {
  for (const mutate of [
    (r) => r.messages.pop() && r.messages.pop(),
    (r) => r.messages.push(r.messages[3]),
    (r) => (r.messages[2].data.tool_calls[1].id = 'a'),
    (r) => (r.messages[3].data.tool_call_id = 'no-match'),
    (r) => r.messages.push(r.messages[1]),
    (r) => (r.messages[2].data.invalid_tool_calls = [{}]),
  ]) {
    const copy = structuredClone(lc);
    mutate(copy);
    assert.throws(() => toDataset(copy, lang));
  }
  const bad = structuredClone(ot);
  delete bad.steps[1].observations[0].content;
  bad.steps[1].observations[0].output_summary = 'preview only';
  const r = cmd(['dataset', '--from', 'opentraces'], [ot, { ...bad, trace_id: 'secret-run' }]);
  assert.equal(r.status, 2);
  assert.equal(r.stdout, '');
  assert.match(r.stderr, /Run 2/);
  assert.doesNotMatch(r.stderr, /secret-run|preview only/);
  assert.throws(() => toDataset([ot, ot], trace), /duplicate run/);
  assert.throws(() => toDataset({ ...ot, system_prompts: {} }, trace), /Missing system prompt/);
  assert.throws(() => toDataset({ ...ot, steps: ot.steps.toReversed() }, trace), /step_index/);
  assert.throws(() => toTurn(ot.steps[1], { ...trace, seq: 1 }), /precede/);
});

test('custom JSON pointers support nested paths and escaped keys, never prototype traversal', () => {
  const d = ok(
    ['dataset', '--from', 'custom', '--map', path('dataset-map.json')],
    file('custom.json'),
  );
  assert.deepEqual(d.references[0].steps, toDataset(ot, trace).references[0].steps);
  const map = { input: '/a~1b/~0', steps: '/list', step: { tool: '/t', args: '/a', output: '/o' } };
  const row = { 'a/b': { '~': 'question' }, list: [{ t: 'read', a: {}, o: null }] };
  assert.equal(toDataset(row, { from: 'custom', map }).references[0].steps[0].output, null);
  for (const input of ['/constructor', '/__proto__/constructor', 'malformed', '/unknown']) {
    assert.throws(() => toDataset(row, { from: 'custom', map: { ...map, input } }));
  }
});

test('live conversion separates compactor usage and rejects incomplete or ambiguous reports', () => {
  const r = file('turn.json');
  const map = file('turn-map.json');
  const turn = ok(
    ['turn', '--from', 'custom', '--seq', '2', '--final', '--map', path('turn-map.json')],
    r,
  );
  assert.equal(turn.contextReport.compaction.usage.costUsd, 0.001);
  assert.equal(turn.usage.costUsd, 0.002);
  assert.equal(turn.final, true);
  assert.equal(turn.seq, 2);
  assert.deepEqual(
    toTurn({ ...lc.messages[2], contextReport: turn.contextReport }, { ...lang, seq: 1 })
      .contextReport,
    turn.contextReport,
  );
  for (const invalid of [
    { ...r.memory, removed: -1 },
    { ...r.memory, status: 'ok' },
    { ...r.memory, usage: { costUsd: 0 } },
  ]) {
    assert.throws(() => toTurn({ ...r, memory: invalid }, { from: 'custom', map, seq: 1 }));
  }
  assert.throws(() => toTurn(lc.messages[2], { ...lang, seq: 1, final: true }));
  assert.throws(() => toTurn(lc.messages[1], { ...lang, seq: 1 }));
  assert.throws(() => toTurn(lc.messages[2], { ...lang, seq: 0 }));
});

test('executor replies and transcript never expose verdicts, leases, observations or the case plan', () => {
  const replies = [
    { id: 'b', output: 2, assessment: { note: 'private' } },
    { id: 'a', output: 'A', evidence: ['private'] },
  ];
  assert.deepEqual(fromReplies(replies, 'custom', { reply: { key: '/id', result: '/output' } }), [
    { key: 'b', result: 2 },
    { key: 'a', result: 'A' },
  ]);
  assert.throws(() => fromReplies(replies, 'custom', { reply: { private: '/assessment' } }));
  assert.throws(() => fromReplies({ ready: false }, 'langchain'));
  assert.throws(() => fromReplies([replies[0], replies[0]], 'opentraces'));
  const langReplies = ok(['replies', '--to', 'langchain'], { ready: true, replies });
  assert.deepEqual(langReplies[0], { type: 'tool', data: { content: '2', tool_call_id: 'b' } });
  const t = toTurn(lc.messages[2], { ...lang, seq: 1 });
  const ctx = {
    run: { id: 'fixture', turns: [{ ...t, decision: { replies, observation: 'private' } }] },
    input: 'Find A',
    plan: 'private',
  };
  for (const to of ['langchain', 'opentraces']) {
    const messages = transcript(ctx, to);
    assert.ok(!JSON.stringify(messages).includes('private'));
    const d = toDataset(messages, { from: to });
    assert.equal(d.cases[0].plan.source.simulated, true);
    const ref = d.references[0];
    assert.deepEqual(
      ref.steps.map((s) => s.output),
      ['A', '2'],
    );
  }
  ctx.run.turns[0].decision.replies = [replies[0]];
  assert.throws(() => transcript(ctx, 'langchain'), /Missing/);
});
