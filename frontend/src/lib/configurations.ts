import type { Criterion, Experiment } from '../api.ts';

export const effortLevels = ['inherit', 'none', 'minimal', 'low', 'medium', 'high', 'xhigh', 'max'];
export const effortName = (level: string) => (level === 'inherit' ? 'Agent default' : level);

export function configurationLabel({
  model,
  reasoningEffort,
}: {
  model: string;
  reasoningEffort?: string;
}) {
  return reasoningEffort ? model + ' · ' + effortName(reasoningEffort) : model;
}

export function configurations(models: string[], levels?: string[]) {
  return models.flatMap((model) =>
    levels?.length
      ? levels.map((reasoningEffort) => ({ model, reasoningEffort }))
      : [{ model, reasoningEffort: undefined }],
  );
}

// Tables, filters and chart series use a single display key. Keep the original API
// manifest intact for launching and inspecting runs.
export function comparisonView(experiment: Experiment): Experiment {
  const { models, reasoningEfforts, balance } = experiment;
  if (!reasoningEfforts?.length) return experiment;
  const scoped = <T extends Criterion>(rule: T) => ({
    ...rule,
    model: configurationLabel({
      model: rule.model ?? models[models.length - 1],
      reasoningEffort: rule.reasoningEffort ?? reasoningEfforts[reasoningEfforts.length - 1],
    }),
  });
  return {
    ...experiment,
    models: configurations(models, reasoningEfforts).map(configurationLabel),
    runs: experiment.runs.map((r) => ({ ...r, model: configurationLabel(r) })),
    criteria: experiment.criteria.map(scoped),
    balance: balance && {
      ...balance,
      metrics: balance.metrics.map((m) => ({ ...m, model: configurationLabel(m) })),
      checks: balance.checks.map(scoped),
    },
  };
}
