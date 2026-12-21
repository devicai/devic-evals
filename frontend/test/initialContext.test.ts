import { test } from 'node:test';
import assert from 'node:assert/strict';
import { startInfo, toolOrigins } from '../src/lib/initialContext.ts';
import type { Run } from '../src/api.ts';

const run: Run = {
  id: 'run',
  model: 'test',
  status: 'completed',
  caseId: 'case',
  state: {},
  repetition: 1,
  turns: [
    { seq: 1, id: 'a', text: '', calls: [{ id: 'one', tool: 'read', args: {} }], final: false },
    { seq: 2, id: 'b', text: '', calls: [{ id: 'two', tool: 'read', args: {} }], final: true },
  ],
};
const host = { target: 'example', kind: 'agent', provider: 'demo', model: 'test', startedAt: '' };

test('a missing declaration is unknown even with a matching tool call', () => {
  assert.equal(startInfo(run).kind, 'unknown');
  assert.equal(startInfo({ ...run, host }).kind, 'unknown');
  assert.equal(toolOrigins(run, 'read').injected, undefined);
  assert.equal(startInfo({ ...run, host: { ...host, initialContext: [] } }).kind, 'fresh');
});

test('one tool may occur in both injected history and several evaluated turns', () => {
  const mixed: Run = {
    ...run,
    host: {
      ...host,
      initialContext: [
        { role: 'user', text: 'Hello', source: 'unknown' },
        { role: 'tool', tool: 'read', args: {}, output: null, source: 'synthetic' },
      ],
    },
  };
  assert.equal(startInfo(mixed).kind, 'injected');
  assert.deepEqual(toolOrigins(mixed, 'read'), {
    injected: [2],
    calls: [
      { turn: 1, call: 'one' },
      { turn: 2, call: 'two' },
    ],
  });
  assert.deepEqual(toolOrigins(mixed, 'write'), { injected: [], calls: [] });
});
