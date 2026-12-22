import type { DatasetInput, Run } from '../api';
import { isObject as record } from './drafts.ts';
import { outcomeOf, verdictOf } from './visual.ts';

export type Case = DatasetInput['cases'][number];
export function decisiveTurn(run: Run) {
  const outcome = outcomeOf(run);
  if (outcome === 'pass') return run.turns.at(-1);
  if (outcome === 'fail' || outcome === 'review')
    return run.turns.find((t) => verdictOf(t) === outcome);
}

export function neighboringRun(runs: Run[], current: Run, caseId: string) {
  const choices = runs.filter((r) => r.caseId === caseId);
  const same = choices.filter(
    (r) =>
      r.model === current.model &&
      r.reasoningEffort === current.reasoningEffort &&
      r.contextVariantId === current.contextVariantId,
  );
  return same.find((r) => r.repetition === current.repetition) ?? same[0] ?? choices[0];
}

export const assessmentSchema = {
  type: 'array',
  description:
    'One grade per case expectation ID. Cite actual turns and optional call IDs from this run. Use [] for cases without expectations.',
  items: {
    type: 'object',
    required: ['id', 'status'],
    additionalProperties: false,
    properties: {
      id: { type: 'string', minLength: 1 },
      status: { enum: ['met', 'not_met', 'unclear'] },
      note: { type: 'string' },
      evidence: {
        type: 'array',
        items: {
          type: 'object',
          required: ['turn'],
          additionalProperties: false,
          properties: {
            turn: { type: 'integer', minimum: 1 },
            call: { type: 'string', minLength: 1 },
          },
        },
      },
    },
  },
};

type Assessment = {
  status: 'met' | 'not_met' | 'unclear';
  note?: string;
  evidence: { turn: number; call?: string; tool?: string }[];
  missingEvidence: boolean;
};

// Result schemas are user-defined. Never infer a grade from the run outcome or a partial ID.
export function assessmentsFor(run: Run, values: unknown) {
  const assessments = new Map<string, Assessment>();
  if (!Array.isArray(values)) return assessments;
  const seen = new Set<string>();
  const turns = new Map(run.turns.map((t) => [t.seq, t]));
  for (const entry of values) {
    if (!record(entry) || typeof entry.id !== 'string') continue;
    const { id, status, note, evidence } = entry;
    if (seen.has(id)) {
      assessments.delete(id);
      continue;
    }
    seen.add(id);
    if (status !== 'met' && status !== 'not_met' && status !== 'unclear') continue;
    const point: Assessment = {
      status,
      note: typeof note === 'string' ? note : undefined,
      evidence: [],
      missingEvidence: evidence !== undefined && !Array.isArray(evidence),
    };
    for (const ref of Array.isArray(evidence) ? evidence : []) {
      const t = record(ref) && typeof ref.turn === 'number' && turns.get(ref.turn);
      if (!t) {
        point.missingEvidence = true;
        continue;
      }
      const call = t.calls.find((c) => c.id === ref.call);
      if (ref.call !== undefined && !call) {
        point.missingEvidence = true;
        continue;
      }
      point.evidence.push({ turn: t.seq, call: call?.id, tool: call?.tool });
    }
    assessments.set(id, point);
  }
  return assessments;
}
