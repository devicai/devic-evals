import { test } from 'node:test';
import assert from 'node:assert/strict';
import { evidencePath, resolveEvidence, sameOutput } from '../src/lib/evidence.ts';

const steps = [
  { tool: 'read', args: {}, output: 'before' },
  { tool: 'read', args: {}, output: 'after' },
];
const dataset = { name: 'test', cases: [], references: [{ id: 'run:a & b', steps }] };

test('a citation identifies a one-based step, including IDs with colons and URL characters', () => {
  const id = 'run:a & b:2';
  const url = new URL(evidencePath('data/1', id), 'https://example.test');
  assert.equal(url.pathname, '/datasets/data%2F1');
  const source = resolveEvidence(dataset, url.searchParams.get('evidence')!);
  assert.equal(source?.position, 2);
  assert.equal(source?.step.output, 'after');
});

test('missing or malformed evidence never falls back to another step', () => {
  for (const id of ['run:a & b:0', 'run:a & b:3', 'run:a & b:01', 'run:a & b:1e0', 'other:1', '1']) {
    assert.equal(resolveEvidence(dataset, id), undefined);
  }
});

test('compare output values without treating reordered object keys as changes', () => {
  assert.ok(sameOutput({ a: [null, 1], b: false }, { b: false, a: [null, 1] }));
  assert.ok(!sameOutput([1, 2], [2, 1]));
  assert.ok(!sameOutput({}, []));
  assert.ok(!sameOutput({ n: 1 }, { n: '1' }));
});
