import type { Result, Run } from './domain';

export function verdictCounts(experiment: {
  runs: Pick<Run, 'id' | 'status'>[];
  results: Pick<Result, 'scope' | 'value'>[];
}) {
  const latest = new Map(experiment.results.map(({ scope, value }) => [scope, value]));
  const counts = { pass: 0, fail: 0, review: 0 };
  for (const run of experiment.runs) {
    if (run.status !== 'completed') continue;
    const verdict = latest.get(run.id)?.verdict;
    if (verdict === 'pass' || verdict === 'fail' || verdict === 'review') counts[verdict]++;
  }
  return counts;
}
