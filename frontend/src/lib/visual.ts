/** What the result views draw. Pure functions, so every rule here is tested. */
import type { Criterion, Experiment, ResultVersion, Run, Turn, Verdict } from '../api';
import { countVerdicts, EXPERIMENT_SCOPE, runUsage, versionsOf } from './evaluation.ts';

export function compactionEvent(turn: Turn) {
  const report = turn.contextReport;
  if (!report?.compaction) return;
  const { status } = report.compaction;
  const title = {
    applied: 'Context compacted',
    degraded: 'Compaction degraded',
    failed: 'Compaction failed',
  }[status];
  return { title, status, timing: 'Before turn ' + turn.seq };
}

export type TurnVerdict = Verdict | 'pending';

/**
 * What the verdicts of a run add up to. It is not its status: a completed run can
 * fail. The service counts a run in the pass rate only when all its turns pass.
 */
export type Outcome = 'fail' | 'review' | 'pass' | 'pending' | 'cancelled';

/** From most to least urgent. */
export const OUTCOMES: Outcome[] = ['fail', 'review', 'pending', 'cancelled', 'pass'];

export const verdictOf = (turn: Turn): TurnVerdict => turn.decision?.verdict ?? 'pending';

export function outcomeOf(run: Run): Outcome {
  const verdicts = run.turns.map(verdictOf);
  if (verdicts.includes('fail')) return 'fail';
  if (verdicts.includes('review')) return 'review';
  if (run.status === 'cancelled') return 'cancelled';
  return run.status === 'completed' && verdicts.length && !verdicts.includes('pending')
    ? 'pass'
    : 'pending';
}

export function countOutcomes(runs: Run[]): Record<Outcome, number> {
  const count = { fail: 0, review: 0, pending: 0, cancelled: 0, pass: 0 };
  for (const run of runs) count[outcomeOf(run)] += 1;
  return count;
}

const plural = (count: number, word: string) => `${count} ${word}${count === 1 ? '' : 's'}`;

/** One sentence for the whole experiment. */
export function headline(runs: Run[]): string {
  if (!runs.length) return 'This experiment has no runs';
  const count = countOutcomes(runs);
  const problems = [
    count.fail && `${count.fail} failed`,
    count.review && `${count.review} to review`,
  ].filter(Boolean);
  if (count.pending) {
    const decided = count.pass + count.fail + count.review;
    return decided
      ? [`${count.pass} passed so far`, ...problems].join(', ')
      : 'No run has an outcome yet';
  }
  if (count.cancelled === runs.length) return 'Every run was cancelled';
  return count.pass === runs.length
    ? `${runs.length === 1 ? 'The run' : `All ${runs.length} runs`} passed every turn`
    : `${count.pass} of ${plural(runs.length, 'run')} passed every turn`;
}

export interface Coverage {
  key: 'runs' | 'verdicts' | 'results' | 'usage';
  done: number;
  total: number;
}

/** How much of the experiment the numbers on screen are based on. */
export function coverage({ runs, results }: Pick<Experiment, 'runs' | 'results'>): Coverage[] {
  const turns = runs.flatMap((run) => run.turns);
  const scopes = new Set(results.map((result) => result.scope));
  return [
    {
      key: 'runs',
      done: runs.filter((run) => run.status === 'completed').length,
      total: runs.length,
    },
    { key: 'verdicts', done: turns.filter((turn) => turn.decision).length, total: turns.length },
    { key: 'results', done: runs.filter((run) => scopes.has(run.id)).length, total: runs.length },
    { key: 'usage', done: turns.filter((turn) => turn.usage).length, total: turns.length },
  ];
}

export interface Issue {
  run: Run;
  outcome: 'fail' | 'review';
  /** The first turn with the worst verdict of the run. */
  turn: Turn;
  /** Other turns that did not pass. */
  others: number;
}

/** Runs with a verdict other than pass: failures first, then in the order of the plan. */
export function findIssues(runs: Run[]): Issue[] {
  return runs
    .flatMap((run): Issue[] => {
      const outcome = outcomeOf(run);
      if (outcome !== 'fail' && outcome !== 'review') return [];
      const { fail, review } = countVerdicts([run]);
      const turn = run.turns.find((item) => verdictOf(item) === outcome);
      return [{ run, outcome, turn, others: fail + review - 1 }];
    })
    .sort((a, b) => OUTCOMES.indexOf(a.outcome) - OUTCOMES.indexOf(b.outcome));
}

export interface StripCell {
  verdict: TurnVerdict;
  from: number;
  to: number;
}

const URGENCY: TurnVerdict[] = ['fail', 'review', 'pending', 'pass'];

/**
 * Verdicts in order. Long runs are grouped into `max` cells, and each cell keeps its
 * most urgent verdict so that a single failure never disappears.
 */
export function verdictStrip(turns: Turn[], max = 16): StripCell[] {
  const size = Math.max(1, Math.ceil(turns.length / max));
  const cells: StripCell[] = [];
  for (let start = 0; start < turns.length; start += size) {
    const group = turns.slice(start, start + size);
    const present = group.map(verdictOf);
    cells.push({
      verdict: URGENCY.find((verdict) => present.includes(verdict)),
      from: group[0].seq,
      to: group[group.length - 1].seq,
    });
  }
  return cells;
}

export interface MatrixRow {
  caseId: string;
  cells: { model: string; runs: Run[]; passed: number }[];
}

/** Runs by case and model, in the order in which the experiment lists them. */
export function caseMatrix(runs: Run[], models: string[]): MatrixRow[] {
  return [...new Set(runs.map((run) => run.caseId))].map((caseId) => ({
    caseId,
    cells: models.map((model) => {
      const own = runs
        .filter((run) => run.caseId === caseId && run.model === model)
        .sort((a, b) => a.repetition - b.repetition);
      return {
        model,
        runs: own,
        passed: own.filter((run) => outcomeOf(run) === 'pass').length,
      };
    }),
  }));
}

/** Completed runs that did not pass where the same run of the baseline did. */
export function regressions(runs: Run[], baseline: string): Set<string> {
  const key = (run: Run) => JSON.stringify([run.caseId, run.repetition]);
  const passed = new Set(
    runs.filter((run) => run.model === baseline && outcomeOf(run) === 'pass').map(key),
  );
  return new Set(
    runs
      .filter(
        (run) =>
          run.model !== baseline &&
          run.status === 'completed' &&
          outcomeOf(run) !== 'pass' &&
          passed.has(key(run)),
      )
      .map((run) => run.id),
  );
}

export interface ToolLane {
  tool: string;
  total: number;
  /** One entry per turn. `callId` is the first call to this tool in the turn. */
  turns: { count: number; callId?: string; hosted: boolean }[];
}

/** Calls by tool and turn, most used first. */
export function toolLanes(turns: Turn[]): ToolLane[] {
  const lanes = new Map<string, ToolLane>();
  turns.forEach((turn, index) => {
    for (const call of turn.calls) {
      let lane = lanes.get(call.tool);
      if (!lane) {
        lane = {
          tool: call.tool,
          total: 0,
          turns: turns.map(() => ({ count: 0, hosted: false })),
        };
        lanes.set(call.tool, lane);
      }
      const cell = lane.turns[index];
      lane.total += 1;
      cell.count += 1;
      cell.callId ??= call.id;
      if (call.control) cell.hosted = true;
    }
  });
  return [...lanes.values()].sort((a, b) => b.total - a.total);
}

const PERCENT = new Set(['passRate', 'resultRate']);

export interface CheckScale {
  /** Percentages of the track. */
  from: number;
  to: number;
  threshold: number;
}

/** Places the measured and the required value of a check on one axis that has zero. */
export function checkScale(
  { metric, value }: Pick<Criterion, 'metric' | 'value'>,
  actual: number | null | undefined,
): CheckScale | null {
  if (actual == null) return null;
  const low = Math.min(0, actual, value);
  const high = PERCENT.has(metric) ? 100 : Math.max(0, actual, value) * 1.15;
  if (high <= low) return null;
  const at = (number: number) =>
    Math.min(100, Math.max(0, (100 * (number - low)) / (high - low)));
  return {
    from: at(Math.min(0, actual)),
    to: at(Math.max(0, actual)),
    threshold: at(value),
  };
}

export type UsageMetric = 'costUsd' | 'tokens' | 'latencyMs';

export interface RunMeasure {
  run: Run;
  value: number;
  /** Input tokens read from the cache. Only for tokens. */
  cached: number;
  /** Some turns did not report usage, so the real value is higher. */
  partial: boolean;
}

/** Runs that reported usage, highest first. The others are left out, not set to zero. */
export function measureRuns(runs: Run[], metric: UsageMetric): RunMeasure[] {
  return runs
    .flatMap((run): RunMeasure[] => {
      const usage = runUsage(run);
      if (!usage.measured) return [];
      const tokens = metric === 'tokens';
      return [
        {
          run,
          value: tokens ? usage.inputTokens + usage.outputTokens : usage[metric],
          cached: tokens ? usage.cachedTokens : 0,
          partial: usage.measured < usage.turns,
        },
      ];
    })
    .sort((a, b) => b.value - a.value);
}

/** How the values of one field are spread over the current run results. */
export type FieldSummary = { field: string; missing: number } & (
  | { kind: 'values'; values: { label: string; count: number }[] }
  | { kind: 'range'; min: number; median: number; max: number; count: number }
);

const MAX_VALUES = 5;
const MAX_LABEL = 40;

/**
 * Describes the top-level fields of the current run results. The schema belongs to each
 * experiment, so nothing here says whether a value is good. Free text, lists and objects
 * are left out because they can only be read one by one.
 */
export function summarizeResults(runs: Run[], results: ResultVersion[]): FieldSummary[] {
  const current = runs.flatMap((run) => versionsOf(results, run.id)[0]?.value ?? []);
  const fields = [...new Set(current.flatMap((value) => Object.keys(value)))];
  return fields.flatMap((field): FieldSummary[] => {
    const found = current
      .filter((value) => Object.hasOwn(value, field) && value[field] !== null)
      .map((value) => value[field]);
    const missing = current.length - found.length;
    if (!found.length) return [];
    if (found.every((value): value is number => typeof value === 'number')) {
      const sorted = [...found].sort((a, b) => a - b);
      const half = Math.floor(sorted.length / 2);
      return [
        {
          field,
          missing,
          kind: 'range',
          min: sorted[0],
          median: sorted.length % 2 ? sorted[half] : (sorted[half - 1] + sorted[half]) / 2,
          max: sorted[sorted.length - 1],
          count: sorted.length,
        },
      ];
    }
    const flags = found.every((value) => typeof value === 'boolean');
    const words = found.every(
      (value) => typeof value === 'string' && value.length <= MAX_LABEL,
    );
    if (!flags && !words) return [];
    const count = new Map<string, number>();
    for (const value of found) {
      const label = flags ? (value ? 'Yes' : 'No') : String(value);
      count.set(label, (count.get(label) ?? 0) + 1);
    }
    // Short texts that never repeat are names or notes, not categories.
    if (count.size > MAX_VALUES || (words && count.size > 1 && count.size === found.length)) {
      return [];
    }
    return [
      {
        field,
        missing,
        kind: 'values',
        values: [...count]
          .map(([label, total]) => ({ label, count: total }))
          .sort((a, b) => b.count - a.count || a.label.localeCompare(b.label)),
      },
    ];
  });
}

export const experimentResult = (results: ResultVersion[]) =>
  versionsOf(results, EXPERIMENT_SCOPE)[0];

const base = (experimentId: string) => `/experiments/${encodeURIComponent(experimentId)}`;

/** A run, or one of its turns and calls. */
export function runPath(
  experimentId: string,
  runId: string,
  target?: { turn?: number; call?: string },
) {
  const query = new URLSearchParams();
  if (target?.turn !== undefined) query.set('turn', String(target.turn));
  if (target?.call !== undefined) query.set('call', target.call);
  const path = `${base(experimentId)}/runs/${encodeURIComponent(runId)}`;
  return query.size ? `${path}?${query}` : path;
}

export type RunFilter = 'outcome' | 'case' | 'model' | 'status';

/** The table of runs with its filters set. */
export function runsPath(experimentId: string, filters: Partial<Record<RunFilter, string[]>> = {}) {
  const query = new URLSearchParams({ tab: 'runs' });
  for (const [name, values] of Object.entries(filters)) {
    for (const value of values) query.append(name, value);
  }
  return `${base(experimentId)}?${query}`;
}

/** Tells apart runs of one case: repetition and, when it is known, the tools on offer. */
export function runDetails(run: Run) {
  return [
    `repetition ${run.repetition}`,
    run.toolCount !== undefined && plural(run.toolCount, 'tool'),
  ]
    .filter(Boolean)
    .join(' · ');
}
