import type { Experiment, Run } from '../api';
import { runUsage } from './evaluation.ts';
import { outcomeOf } from './visual.ts';

export const changes = ['regression', 'improvement', 'both', 'neither'] as const;
export type Transition = (typeof changes)[number];

export function measuredRun(run: Run) {
  const usage = runUsage(run);
  const measured = usage.turns > 0 && usage.measured === usage.turns;
  let input = 0;
  return {
    run,
    outcome: outcomeOf(run),
    total: measured ? usage : null,
    first: run.turns[0]?.usage?.costUsd ?? null,
    cumulative: measured ? run.turns.map((t) => (input += t.usage!.inputTokens)) : [],
  };
}

export type ComparedRun = ReturnType<typeof measuredRun>;
export interface Pair {
  baseline: ComparedRun;
  candidate: ComparedRun;
  change: Transition;
}

// A case may repeat or run under several effort and context configurations.
// Compare only corresponding repetitions. Ambiguous manifests use the regular summary.
export function pairRuns(runs: Run[], baseline: string, candidate: string): Pair[] {
  const key = (r: Run) => JSON.stringify([r.caseId, r.repetition]);
  const left = runs.filter((r) => r.model === baseline);
  const right = runs.filter((r) => r.model === candidate);
  if (baseline === candidate || left.length !== right.length) return [];
  const byKey = new Map(right.map((r) => [key(r), r]));
  const pairs: Pair[] = [];
  for (const a of left) {
    const b = byKey.get(key(a));
    if (!b || a.status !== 'completed' || b.status !== 'completed') return [];
    byKey.delete(key(a));
    const ref = measuredRun(a),
      next = measuredRun(b);
    if (ref.outcome === 'pending' || next.outcome === 'pending') return [];
    const change =
      ref.outcome === 'pass'
        ? next.outcome === 'pass'
          ? 'both'
          : 'regression'
        : next.outcome === 'pass'
          ? 'improvement'
          : 'neither';
    pairs.push({ baseline: ref, candidate: next, change });
  }
  return pairs;
}

export function firstTurnComparison(pairs: Pair[]) {
  if (!pairs.length || pairs.some((p) => !p.candidate.total || !p.baseline.total)) return null;
  let first = 0,
    total = 0,
    higher = 0;
  for (const { baseline, candidate } of pairs) {
    first += candidate.first!;
    total += candidate.total!.costUsd;
    if (candidate.first! > baseline.total!.costUsd) higher++;
  }
  return total > 0 ? { share: (100 * first) / total, higher } : null;
}

/** Use the same candidate and pairing constraints as the experiment summary. */
export function comparisonQuery(experiment: Experiment, runId: string) {
  const { models, runs, balance } = experiment;
  if (models.length < 2 || !balance || experiment.status === 'cancelled') return;
  const current = runs.find((r) => r.id === runId);
  if (!current || current.archivedAt) return;
  const baseline = models[0];
  const candidate = current.model === baseline ? models.at(-1) : current.model;
  const pairs = pairRuns(runs, baseline, candidate);
  const match = pairs.find((p) => p.baseline.run.id === runId || p.candidate.run.id === runId);
  if (!match || match.baseline.run.archivedAt || match.candidate.run.archivedAt) return;
  if (
    [baseline, candidate].some(
      (m) => balance.metrics.find((row) => row.model === m)?.runs !== pairs.length,
    )
  )
    return;
  return new URLSearchParams({ candidate, compare: match.candidate.run.id }).toString();
}
