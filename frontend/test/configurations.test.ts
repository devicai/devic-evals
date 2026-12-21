import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Experiment } from '../src/api.ts';
import { comparisonView, configurations, configurationLabel } from '../src/lib/configurations.ts';

test('model and effort stay paired in tables, criteria and run filters', () => {
  const models = ['original', 'other'];
  const levels = ['inherit', 'low'];
  const rows = configurations(models, levels);
  const manifest = {
    models,
    reasoningEfforts: levels,
    runs: rows,
    criteria: [{ model: 'original' }],
    balance: { metrics: rows, checks: [rows[2]] },
  } as unknown as Experiment;
  const view = comparisonView(manifest);
  assert.deepEqual(view.models, [
    'original · Agent default',
    'original · low',
    'other · Agent default',
    'other · low',
  ]);
  assert.deepEqual(
    view.balance?.metrics.map((m) => m.model),
    view.models,
  );
  assert.deepEqual(
    view.runs.map((r) => r.model),
    view.models,
  );
  assert.equal(view.criteria[0].model, view.models[1]);
  assert.equal(view.balance?.checks[0].model, view.models[2]);
  assert.equal(manifest.runs[1].model, 'original');
  assert.deepEqual(configurations(models).map(configurationLabel), models);
});
