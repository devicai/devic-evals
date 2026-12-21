import type { Experiment, Run } from './domain';
import { goalReport } from './projects';

const start = Date.UTC(2026, 1, 1);
const time = (ms: number) => new Date(start + ms).toISOString();
function fixture() {
  const turns = (gaps: number[], pass: boolean) =>
    gaps.map((ms) => ({
      createdAt: time(ms),
      decision: { verdict: pass ? 'pass' : 'review' },
      usage: { inputTokens: 50, outputTokens: 20, cachedTokens: 30 },
    }));
  const runs = [
    { host: { startedAt: time(0) }, turns: turns([100, 300, 600], true) },
    { host: { startedAt: time(100) }, turns: turns([400, 800], false) },
  ] as Run[];
  return {
    status: 'completed',
    runs,
    goals: {
      maxTotalCostUsd: 0.3,
      minPassRate: 50,
      maxMeanMessageLatencyMs: 300,
      maxMeanRunDurationMs: 650,
      maxMeanTokensPerRun: 175,
    },
  } as Experiment;
}
test('uses all runs, actual message gaps within each run and cached tokens once', () => {
  const e = fixture();
  expect(goalReport(e, 0.1 + 0.2).goalReport).toMatchObject({
    status: 'met',
    checks: [{ passed: true }, { actual: 50 }, { actual: 300 }, { actual: 650 }, { actual: 175 }],
  });
  e.runs[1].archivedAt = time(1000);
  expect(goalReport(e, 0.5).goalReport).toMatchObject({
    status: 'missed',
    checks: [{ passed: false }, { actual: 50 }, { actual: 300 }, { actual: 650 }, { actual: 175 }],
  });
  e.goals = { minPassRate: 51 };
  expect(goalReport(e, null).goalReport?.status).toBe('missed');
});
test('does not present partial telemetry or unfinished runs as passing', () => {
  const e = fixture();
  e.runs.forEach((r) => {
    r.turns = r.turns.slice(0, 1);
  });
  delete e.runs[0].host;
  delete e.runs[0].turns[0].usage;
  expect(goalReport(e, null).goalReport).toMatchObject({
    status: 'unknown',
    checks: [
      { actual: null, passed: null },
      { actual: 50 },
      { actual: null },
      { actual: null },
      { actual: null },
    ],
  });
  e.status = 'running';
  expect(goalReport(e, 0).goalReport?.status).toBe('pending');
  e.status = 'cancelled';
  expect(goalReport(e, 0).goalReport?.status).toBe('cancelled');
  delete e.goals;
  expect(goalReport(e, null)).toEqual({});
});
