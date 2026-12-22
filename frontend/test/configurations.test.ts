import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Experiment } from '../src/api.ts';
import { comparisonView, configurations, configurationLabel } from '../src/lib/configurations.ts';

test('context variants expand the model and effort matrix with the right criterion scope', () => {
  const models = ['original'];
  const reasoningEfforts = ['low', 'high'];
  const contextVariants = [{ id: 'base' }, { id: 'short' }];
  const runs = configurations(models, reasoningEfforts, contextVariants);
  const view = comparisonView({
    models,
    reasoningEfforts,
    contextVariants,
    runs,
    criteria: [{ contextVariantId: 'base' }],
    balance: { metrics: runs, checks: [runs[1]] },
  } as unknown as Experiment);
  assert.deepEqual(view.models, [
    'original · low · Context base',
    'original · low · Context short',
    'original · high · Context base',
    'original · high · Context short',
  ]);
  assert.equal(view.criteria[0].model, view.models[2]);
  assert.equal(view.balance?.checks[0].model, view.models[1]);
  assert.equal(view.runs[1].model, view.models[1]);
});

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
