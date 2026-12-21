import type { ResultVersion, Run, Usage, Verdict } from '../api';

export const EXPERIMENT_SCOPE = 'experiment';

export interface RunUsage extends Usage {
  /** Turns that reported usage. Totals are partial when it is below `turns`. */
  measured: number;
  turns: number;
}

export function runUsage(run: Run): RunUsage {
  const total: RunUsage = {
    inputTokens: 0,
    cachedTokens: 0,
    outputTokens: 0,
    costUsd: 0,
    latencyMs: 0,
    measured: 0,
    turns: run.turns.length,
  };
  for (const { usage } of run.turns) {
    if (!usage) continue;
    total.measured += 1;
    total.inputTokens += usage.inputTokens;
    total.cachedTokens += usage.cachedTokens;
    total.outputTokens += usage.outputTokens;
    total.costUsd += usage.costUsd;
    total.latencyMs += usage.latencyMs;
  }
  return total;
}

export type VerdictCount = Record<Verdict | 'pending', number>;

export function countVerdicts(runs: Run[]): VerdictCount {
  const count: VerdictCount = { pass: 0, review: 0, fail: 0, pending: 0 };
  for (const run of runs) {
    for (const turn of run.turns) count[turn.decision?.verdict ?? 'pending'] += 1;
  }
  return count;
}

/** Versions of one scope, newest first. */
export const versionsOf = (results: ResultVersion[], scope: string) =>
  results
    .filter((result) => result.scope === scope)
    .sort((a, b) => b.version - a.version);

export interface Change {
  path: string;
  before?: unknown;
  after?: unknown;
}

const isObject = (value: unknown): value is Record<string, unknown> =>
  value !== null && typeof value === 'object' && !Array.isArray(value);

/** Field changes between two values. Lists are compared as a whole. */
export function changes(before: unknown, after: unknown, path = ''): Change[] {
  if (isObject(before) && isObject(after)) {
    const keys = new Set([...Object.keys(before), ...Object.keys(after)]);
    return [...keys].flatMap((key) =>
      changes(before[key], after[key], path ? `${path}.${key}` : key),
    );
  }
  // Both sides come from JSON, where key order inside lists is kept.
  return JSON.stringify(before) === JSON.stringify(after)
    ? []
    : [{ path, before, after }];
}

/** Cost saved against the baseline, in percent. Null when it is unknown. */
export function savings(baseline: number | null, candidate: number | null) {
  return baseline && candidate !== null
    ? (100 * (baseline - candidate)) / baseline
    : null;
}
