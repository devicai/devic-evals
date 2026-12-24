import { ConflictException, NotFoundException } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { isDeepStrictEqual } from 'node:util';
import {
  Dataset,
  Decision,
  Experiment,
  Run,
  Turn,
  Json,
  conflict,
  assert,
  decision,
  balance,
  fields,
  checkValue,
  now,
  string,
} from './domain';

export function findRun(e: Experiment, runId: string) {
  const run = e.runs.find((r) => r.id === runId);
  if (!run) throw new NotFoundException('Run not found');
  return run;
}
export function active(e: Experiment) {
  conflict(e.status === 'running', 'Experiment not running');
}
function publicRun(r: Run, e: Experiment) {
  const copy = { ...r };
  if (e.catalogSnapshot) copy.toolCount = copy.toolSubset?.length ?? e.catalogSnapshot.tools.length;
  delete copy.toolSubset;
  delete copy.catalogResolved;
  if (!r.host) return copy;
  const host: Omit<typeof r.host, 'keyDigest'> & { keyDigest?: string } = { ...r.host };
  delete host.keyDigest;
  return { ...copy, host };
}
export function context(e: Experiment, d: Dataset, r: Run) {
  const c = d.cases.find((x) => x.id === r.caseId)!;
  return {
    run: publicRun(r, e),
    contextVariant: e.contextVariants?.find((v) => v.id === r.contextVariantId),
    ...(r.host?.setupId ? { agentSetup: e.agentSetups?.[r.host.setupId] } : {}),
    input: c.input,
    ...(c.inputSource && { inputSource: c.inputSource }),
    ...(c.inputPreview && { inputPreview: c.inputPreview }),
    ...(c.title && { title: c.title }),
    ...(c.expectations && { expectations: c.expectations }),
    plan: c.plan,
    referenceIds: c.referenceIds,
    catalog: e.catalog,
    catalogTarget: e.catalogTarget,
    // A snapshot explains the conditions of a reference. Only evidence searches
    // grant citation rights to its individual recorded steps.
    referenceContexts: d.references
      .filter((ref) => c.referenceIds.includes(ref.id))
      .map(({ id, systemPrompt, availableTools }) => ({
        id,
        systemPrompt,
        availableTools,
      })),
    instructions: e.instructions ?? '',
    criteria: e.criteria,
    goals: e.goals,
    projectId: e.projectId,
    runSchema: e.runSchema,
    experimentSchema: e.experimentSchema,
  };
}
export function evidence(e: Experiment, d: Dataset, r: Run, filters: unknown) {
  fields(filters, 'referenceId tool query');
  const { referenceId, tool, query } = filters;
  assert(Object.values(filters).every(string), 'Expected non-empty search filters');
  const allowed = context(e, d, r).referenceIds;
  if (referenceId && !allowed.includes(String(referenceId)))
    throw new NotFoundException('Reference not found');
  const steps = d.references
    .filter((ref) => allowed.includes(ref.id) && (!referenceId || referenceId === ref.id))
    .flatMap((ref) => ref.steps.map((s, i) => ({ ...s, id: ref.id + ':' + (i + 1) })))
    .filter(
      (s) =>
        (!tool || s.tool === tool) &&
        (!query || JSON.stringify(s).toLowerCase().includes(String(query).toLowerCase())),
    );
  r.readSteps = [...new Set([...r.readSteps, ...steps.map((s) => s.id)])];
  return { steps };
}
export function claim(e: Experiment, principal: string, owner: string, ttl: number) {
  assert(string(owner), 'Invalid owner');
  conflict(e.mode === 'external' && e.status !== 'cancelled', 'External supervisor unavailable');
  conflict(!e.lease || Date.parse(e.lease.expiresAt) <= Date.now(), 'Already reserved');
  e.lease = {
    leaseId: randomUUID(),
    owner,
    principal,
    expiresAt: new Date(Date.now() + ttl).toISOString(),
  };
  return { leaseId: e.lease.leaseId, expiresAt: e.lease.expiresAt };
}
export function lease(e: Experiment, principal: string, id: string | undefined) {
  const l = e.lease;
  conflict(
    e.mode === 'external' &&
      l &&
      l.leaseId === id &&
      l.principal === principal &&
      Date.parse(l.expiresAt) > Date.now(),
    'Missing, expired or invalid lease',
  );
  return l;
}
export type Pending = {
  status: 'pending';
  id: string;
  scope: string;
  kind: 'turn' | 'run_result' | 'experiment_result';
  turn?: Turn;
  schema?: Json;
};
export function pending(e: Experiment): Pending | undefined {
  if (e.status === 'grading')
    return {
      status: 'pending',
      scope: 'experiment',
      kind: 'experiment_result',
      id: e.resultEvent!,
      schema: e.experimentSchema,
    };
  if (e.status !== 'running') return;
  const r = e.runs.find((x) => x.status === 'waiting' || x.status === 'grading');
  if (!r) return;
  if (r.status === 'grading')
    return {
      status: 'pending',
      scope: r.id,
      kind: 'run_result',
      id: r.resultEvent!,
      schema: e.runSchema,
    };
  const t = r.turns.at(-1)!;
  return { status: 'pending', scope: r.id, kind: 'turn', id: t.eventId, turn: t };
}
function record(e: Experiment, scope: string, value: unknown, author: string, reason: string) {
  checkValue(scope === 'experiment' ? e.experimentSchema : e.runSchema, value);
  const version = (e.results.findLast((q) => q.scope === scope)?.version ?? 0) + 1;
  const result = { scope, version, value, author, createdAt: now(), reason };
  e.results.push(result);
  return result;
}
function resolve(r: Run, t: Turn, answer: Decision, author: string) {
  t.decision = answer;
  t.author = author;
  t.answeredAt = now();
  for (const [k, v] of Object.entries(answer.patch ?? {})) {
    if (v === null) delete r.state[k];
    else
      Object.defineProperty(r.state, k, {
        value: v,
        enumerable: true,
        configurable: true,
        writable: true,
      });
  }
  const finished = t.final || answer.endOnWait === true;
  r.status = finished ? 'grading' : 'ready';
  if (finished) r.resultEvent = randomUUID();
}
export function respond(e: Experiment, id: string, body: unknown, author: string) {
  conflict(e.status !== 'cancelled', 'Cancelled');
  const r = e.runs.find((run) => run.resultEvent === id || run.turns.some((t) => t.eventId === id));
  const t = r?.turns.find((x) => x.eventId === id);
  if (!r && e.resultEvent !== id) throw new NotFoundException('Event not found');
  const scope = r?.id ?? 'experiment';
  const result = e.results.find((x) => x.scope === scope);
  // The host resolved control calls. A supervisor evaluates them but cannot
  // substitute another search result or grant access to a tool.
  if (
    t?.calls.some((c) => c.control) &&
    typeof body === 'object' &&
    body &&
    'replies' in body &&
    Array.isArray(body.replies)
  ) {
    body = {
      ...body,
      replies: body.replies.map((rep) => {
        const control = t.calls.find((c) => c.id === rep?.id)?.control;
        return control ? { ...rep, output: control.output } : rep;
      }),
    };
  }
  const previous = t ? t.decision : result ? { value: result.value } : undefined;
  if (previous) {
    conflict(isDeepStrictEqual(body, previous), 'Event already resolved differently');
    return { id, status: 'duplicate' };
  }
  if (t && r) {
    conflict(r.status === 'waiting' && t === r.turns.at(-1), 'Not the current event');
    resolve(r, t, decision(body, r, t), author);
  } else {
    fields(body, 'value');
    conflict(r ? r.status === 'grading' : e.status === 'grading', 'Not awaiting this result');
    record(e, scope, body.value, author, 'submitted');
    if (r) r.status = 'completed';
    else e.status = 'completed';
    if (r && e.runs.every((a) => a.status === 'completed')) {
      e.status = 'grading';
      e.balance = balance(e);
      e.resultEvent = randomUUID();
    }
  }
  return { id, status: 'accepted' };
}
export function revise(e: Experiment, scope: string, body: unknown, author: string) {
  conflict(['completed', 'review_required'].includes(e.status), 'Complete the experiment first');
  fields(body, 'value version reason');
  const last = e.results.findLast((x) => x.scope === scope);
  if (!last) throw new NotFoundException('Result not found');
  assert(string(body.reason), 'Reason required');
  if (last.version !== body.version) throw new ConflictException('Stale result version');
  const result = record(e, scope, body.value, author, body.reason);
  if (scope !== 'experiment') {
    e.balance = balance(e);
    e.status = 'review_required';
    const aggregate = e.results.findLast((x) => x.scope === 'experiment')!;
    record(
      e,
      'experiment',
      aggregate.value,
      'system',
      'Review required after ' + scope + ' v' + result.version,
    );
  } else e.status = 'completed';
  return result;
}
export function cancel(e: Experiment) {
  if (e.status === 'cancelled') return;
  conflict(['running', 'grading'].includes(e.status), 'Already finished');
  e.status = 'cancelled';
  delete e.lease;
  for (const r of e.runs) if (r.status !== 'completed') r.status = 'cancelled';
}
export function view(e: Experiment) {
  const details = { ...e };
  delete details.catalogSnapshot;
  delete details.launchHash;
  delete details.lease;
  delete details.jobId;
  delete details.catalogLookups;
  return { ...details, runs: e.runs.map((r) => publicRun(r, e)) };
}
export function output(r: Run, id: string) {
  const t = r.turns.find((t) => t.id === id);
  if (!t) throw new NotFoundException('Turn not found');
  conflict(r.status !== 'cancelled', 'Cancelled');
  const decision = t.decision;
  if (!decision) return { ready: false };
  return {
    ready: true,
    ...(decision.endOnWait && { endOnWait: true }),
    replies: t.calls.map((c) => ({
      id: c.id,
      output: decision.replies.find((x) => x.id === c.id)!.output,
    })),
  };
}
