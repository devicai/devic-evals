import { isDeepStrictEqual } from 'node:util';
import { Experiment, Run, object, validateUsage, conflict, fields, string, assert } from './domain';
import { respond } from './session';

function count(n: unknown) {
  return typeof n === 'number' && Number.isSafeInteger(n) && n >= 0 ? n : null;
}

function readUsage(raw: unknown) {
  const u = object(raw) ? raw : {};
  const details = object(u.prompt_tokens_details) ? u.prompt_tokens_details : {};
  const input = count(u.prompt_tokens ?? u.inputTokens);
  const output = count(u.completion_tokens ?? u.outputTokens);
  const cached = count(details.cached_tokens ?? u.prompt_cache_hit_tokens ?? u.cachedTokens);
  const tokens = input !== null && output !== null ? input + output : count(u.total_tokens);
  return { input, output, cached, tokens };
}

export function providerCost(
  raw: unknown,
  rates?: { input: number; cached: number; output: number },
) {
  if (object(raw) && typeof raw.cost === 'number' && Number.isFinite(raw.cost) && raw.cost >= 0)
    return raw.cost;
  const { input, output, cached } = readUsage(raw);
  if (!rates || input === null || output === null || cached === null || cached > input) return;
  return ((input - cached) * rates.input + cached * rates.cached + output * rates.output) / 1e6;
}

export function externalResponse(e: Experiment, id: string, body: unknown, author: string) {
  const { supervisorUsage, supervisor, ...payload } = object(body) ? body : {};
  if (supervisorUsage !== undefined) validateUsage(supervisorUsage);
  if (supervisor !== undefined) {
    fields(supervisor, 'provider model');
    assert(
      supervisorUsage && string(supervisor.model) && string(supervisor.provider),
      'Invalid supervisor',
    );
  }
  const result = respond(e, id, payload, author);
  if (result.status === 'duplicate') {
    const previous = e.supervisorUsage.find((x) => x.eventId === id);
    conflict(
      previous?.provider === supervisor?.provider &&
        (previous?.model ?? 'external') === (supervisor?.model ?? 'external') &&
        isDeepStrictEqual(previous?.usage, supervisorUsage),
      'Cannot change reported usage',
    );
  } else if (supervisorUsage) {
    e.supervisorUsage.push({
      eventId: id,
      model: supervisor ? String(supervisor.model) : 'external',
      ...(supervisor && { provider: String(supervisor.provider) }),
      latencyMs: supervisorUsage.latencyMs,
      costUsd: supervisorUsage.costUsd,
      usage: supervisorUsage,
    });
  }
  return result;
}

function sum(values: (number | null | undefined)[]) {
  return values.length &&
    values.every((n): n is number => typeof n === 'number' && Number.isFinite(n))
    ? values.reduce((a, b) => a + b, 0)
    : null;
}
function totals(rows: { tokens: number | null; cached: number | null; costUsd?: number | null }[]) {
  return {
    tokens: sum(rows.map((r) => r.tokens)),
    cached: sum(rows.map((r) => r.cached)),
    costUsd: sum(rows.map((r) => r.costUsd)),
  };
}

// The experiment-level result is charged once, outside individual runs.
export function billing(e: Experiment) {
  const reported = new Set(e.supervisorUsage.map((row) => row.eventId));
  const results = new Set(e.results.map((r) => r.scope));
  function group(runs: Run[], aggregate = false) {
    const events = new Set<string>();
    const answered = new Set<string>();
    const turns = runs.flatMap((r) => {
      for (const t of r.turns) {
        events.add(t.eventId);
        if (t.decision) answered.add(t.eventId);
      }
      if (r.resultEvent) {
        events.add(r.resultEvent);
        if (results.has(r.id)) answered.add(r.resultEvent);
      }
      return r.turns;
    });
    if (aggregate && e.resultEvent) {
      events.add(e.resultEvent);
      if (results.has('experiment')) answered.add(e.resultEvent);
    }
    const executor = totals(
      turns.map((t) => ({ ...readUsage(t.usage), costUsd: t.usage?.costUsd })),
    );
    const charges = e.supervisorUsage.filter((x) => events.has(x.eventId));
    const missing = [...answered].some((id) => !reported.has(id));
    const supervisor = totals(
      missing ? [] : charges.map((x) => ({ ...readUsage(x.usage), costUsd: x.costUsd })),
    );
    return { executor, supervisor, combined: totals([executor, supervisor]) };
  }
  return {
    ...group(e.runs, true),
    runs: Object.fromEntries(e.runs.map((r) => [r.id, group([r])])),
  };
}
