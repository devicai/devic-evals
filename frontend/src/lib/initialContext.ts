import type { Run } from '../api';

// Dataset references describe possible evidence. Only a host declaration proves
// what was supplied to the model before its first inference.
export function startInfo(run: Run) {
  const history = run.host?.initialContext;
  if (history === undefined) return { label: 'Prior context unknown', kind: 'unknown' as const };
  if (!history.length) return { label: 'No prior messages injected', kind: 'fresh' as const };
  return {
    label: history.length + ' injected ' + (history.length === 1 ? 'step' : 'steps'),
    kind: 'injected' as const,
  };
}

export function toolOrigins(run: Run, tool: string) {
  const injected = run.host?.initialContext?.flatMap((step, i) =>
    step.role === 'tool' && step.tool === tool ? [i + 1] : [],
  );
  const calls = run.turns.flatMap((t) =>
    t.calls.filter((c) => c.tool === tool).map((c) => ({ turn: t.seq, call: c.id })),
  );
  return { injected, calls };
}
