import type { Criterion, Experiment, ContextVariant } from '../api.ts';

export const effortLevels = ['inherit', 'none', 'minimal', 'low', 'medium', 'high', 'xhigh', 'max'];
export const effortName = (level: string) => (level === 'inherit' ? 'Agent default' : level);

export function configurationLabel({
  model,
  reasoningEffort,
  contextVariantId,
}: {
  model: string;
  reasoningEffort?: string;
  contextVariantId?: string;
}) {
  return [
    model,
    reasoningEffort && effortName(reasoningEffort),
    contextVariantId && 'Context ' + contextVariantId,
  ]
    .filter(Boolean)
    .join(' · ');
}

export function configurations(models: string[], levels?: string[], variants?: ContextVariant[]) {
  const efforts = levels?.length ? levels : [undefined];
  return models.flatMap((model) =>
    efforts.flatMap((reasoningEffort) =>
      variants?.length
        ? variants.map((v) => ({ model, reasoningEffort, contextVariantId: v.id }))
        : [{ model, reasoningEffort }],
    ),
  );
}

// Tables, filters and chart series use a single display key. Keep the original API
// manifest intact for launching and inspecting runs.
export function comparisonView(experiment: Experiment): Experiment {
  const { models, reasoningEfforts, contextVariants, balance } = experiment;
  if (!reasoningEfforts?.length && !contextVariants?.length) return experiment;
  const scoped = <T extends Criterion>(rule: T) => ({
    ...rule,
    model: configurationLabel({
      model: rule.model ?? models[models.length - 1],
      reasoningEffort: rule.reasoningEffort ?? reasoningEfforts?.[reasoningEfforts.length - 1],
      contextVariantId: rule.contextVariantId ?? contextVariants?.[contextVariants.length - 1]?.id,
    }),
  });
  return {
    ...experiment,
    models: configurations(models, reasoningEfforts, contextVariants).map(configurationLabel),
    runs: experiment.runs.map((r) => ({ ...r, model: configurationLabel(r) })),
    criteria: experiment.criteria.map(scoped),
    balance: balance && {
      ...balance,
      metrics: balance.metrics.map((m) => ({ ...m, model: configurationLabel(m) })),
      checks: balance.checks.map(scoped),
    },
  };
}
