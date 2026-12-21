import { z } from 'zod/v4';
import type { Experiment } from './domain';
import { targetSchema } from './catalog';

const limit = z.number().nonnegative();
export const goalsSchema = z.strictObject({
  maxTotalCostUsd: limit
    .optional()
    .describe('Combined executor and supervisor USD, including grading'),
  minPassRate: limit
    .max(100)
    .optional()
    .describe('Minimum percent of runs where every turn passes (0–100)'),
  maxMeanMessageLatencyMs: limit
    .optional()
    .describe('Mean interval between assistant turns within runs, including simulation, in ms'),
  maxMeanRunDurationMs: limit.optional().describe('Mean host start to last assistant turn in ms'),
  maxMeanTokensPerRun: limit
    .optional()
    .describe('Mean executor input and output tokens per run, cached input counted once'),
});
export type Goals = z.infer<typeof goalsSchema>;
export const projectSchema = z.strictObject({
  name: z.string().trim().min(1).max(256),
  target: targetSchema.optional(),
  goals: goalsSchema.optional(),
});
export type Project = z.infer<typeof projectSchema> & {
  id: string;
  createdAt: string;
  archivedAt?: string;
};
export const archiveSchema = z.strictObject({
  kind: z.enum(['projects', 'datasets', 'experiments', 'runs']),
  id: z.string().min(1).max(256),
  experimentId: z.string().min(1).max(256).optional(),
  archived: z.boolean(),
});
export const membershipSchema = z.strictObject({
  kind: z.enum(['datasets', 'experiments']),
  id: z.string().min(1).max(256),
  projectId: z.string().min(1).max(256).nullable(),
});
export function goalReport(e: Experiment, totalCost: number | null) {
  if (!e.goals || !Object.keys(e.goals).length) return {};
  const runs = e.runs;
  const complete = e.status === 'completed' && runs.length > 0;
  const average = (values: number[]) =>
    values.length && values.every((v) => Number.isFinite(v) && v >= 0)
      ? values.reduce((a, b) => a + b, 0) / values.length
      : null;
  const gaps: number[] = [];
  const durations: number[] = [];
  const tokens: number[] = [];
  let passes = 0;
  for (const r of runs) {
    const turns = r.turns;
    if (turns.length && turns.every((t) => t.decision?.verdict === 'pass')) passes++;
    for (let i = 1; i < turns.length; i++)
      gaps.push(Date.parse(turns[i].createdAt) - Date.parse(turns[i - 1].createdAt));
    durations.push(Date.parse(turns.at(-1)?.createdAt ?? '') - Date.parse(r.host?.startedAt ?? ''));
    tokens.push(
      turns.length
        ? turns.reduce(
            (n, t) => (t.usage ? n + t.usage.inputTokens + t.usage.outputTokens : NaN),
            0,
          )
        : NaN,
    );
  }
  const actuals = {
    maxTotalCostUsd: totalCost,
    minPassRate: (100 * passes) / runs.length,
    maxMeanMessageLatencyMs: average(gaps),
    maxMeanRunDurationMs: average(durations),
    maxMeanTokensPerRun: average(tokens),
  };
  const checks = (Object.keys(e.goals) as (keyof Goals)[]).map((metric) => {
    const target = e.goals![metric]!;
    const actual = complete ? actuals[metric] : null;
    const min = metric === 'minPassRate';
    const passed =
      actual === null
        ? null
        : min
          ? actual >= target
          : actual <= target + Number.EPSILON * Math.max(actual, target);
    return { metric, target, actual, op: min ? '>=' : '<=', passed };
  });
  const status = !complete
    ? e.status === 'cancelled'
      ? 'cancelled'
      : 'pending'
    : checks.some((c) => c.passed === false)
      ? 'missed'
      : checks.some((c) => c.passed === null)
        ? 'unknown'
        : 'met';
  return { goalReport: { status, checks } };
}
