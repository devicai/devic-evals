import { verdictCounts } from './verdicts';

it('counts only latest explicit grades of completed runs', () => {
  const runs = ['a', 'b', 'c', 'd'].map((id) => ({ id, status: 'completed' as const }));
  expect(
    verdictCounts({
      runs: [...runs, { id: 'e', status: 'cancelled' }, { id: 'f', status: 'grading' }],
      results: ['a', 'b', 'c', 'd', 'e', 'f', 'experiment', 'a'].map((scope, i) => ({
        scope,
        value: { verdict: ['fail', 'review', 'fail', 'custom', 'pass', 'fail', 'pass', 'pass'][i] },
      })),
    }),
  ).toEqual({ pass: 1, fail: 1, review: 1 });
});
