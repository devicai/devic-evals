import { checkInitialInput, type InputSource } from './initial-input';
import {
  BadRequestException,
  ConflictException,
  UnprocessableEntityException,
} from '@nestjs/common';
import { control, parse, type Target, type Catalog, type Binding, type Control } from './catalog';
import Ajv, { ValidateFunction } from 'ajv/dist/2020';
import {
  variantsSchema,
  contextReportSchema,
  type ContextReport,
  type ContextVariant,
} from './context-variants';
import type { Goals } from './projects';
import { effort, type AgentSetup, type InitialContext } from './agent-setup';
import { randomUUID } from 'node:crypto';
import { isDeepStrictEqual } from 'node:util';

export type Json = Record<string, unknown>;
export interface Step {
  control?: Omit<Control, 'output'>;
  tool: string;
  args: unknown;
  output: unknown;
}
export interface Reference {
  id: string;
  systemPrompt?: string;
  /** Omitted means unknown. An empty list means no tools were offered. */
  availableTools?: { name: string; description?: string; inputSchema?: Json }[];
  steps: Step[];
}
export interface Dataset {
  seriesId?: string;
  version?: number;
  parentId?: string;
  origin?: { system: string; kind: string; id: string; name: string; projectId?: string };
  projectId?: string;
  archivedAt?: string;
  id: string;
  name: string;
  createdAt: string;
  cases: {
    id: string;
    input: unknown;
    inputSource?: InputSource;
    inputPreview?: string;
    title?: string;
    expectations?: { id: string; text: string }[];
    plan: unknown;
    referenceIds: string[];
  }[];
  references: Reference[];
}
export interface Usage {
  inputTokens: number;
  cachedTokens: number;
  outputTokens: number;
  costUsd: number;
  latencyMs: number;
}
export interface Turn {
  contextReport?: ContextReport;
  inferenceUsage?: Usage;
  catalogId?: string;
  visibleTools?: string[];
  id: string;
  seq: number;
  text: string;
  calls: { id: string; tool: string; args: unknown; control?: Control }[];
  final: boolean;
  canEndOnWait?: true;
  usage?: Usage;
  eventId: string;
  createdAt: string;
  decision?: Decision;
  answeredAt?: string;
  author?: string;
}
export interface Decision {
  endOnWait?: boolean;
  verdict: 'pass' | 'review' | 'fail';
  observation: string;
  replies: {
    id: string;
    output: unknown;
    source?: 'synthetic' | 'reference';
    evidence?: string[];
    assessment?: Json;
  }[];
  patch?: Json;
}
export interface Run {
  contextVariantId?: string;
  archivedAt?: string;
  reasoningEffort?: string;
  toolSubset?: string[];
  catalogResolved?: boolean;
  toolCount?: number;
  id: string;
  caseId: string;
  model: string;
  repetition: number;
  status: 'ready' | 'waiting' | 'grading' | 'completed' | 'cancelled';
  host?: {
    setupId?: string;
    initialContext?: InitialContext;
    contextRecoveredAt?: string;
    executionId: string;
    kind: string;
    target: string;
    provider: string;
    model: string;
    finalTool?: string;
    startedAt: string;
    keyDigest: string;
  };
  turns: Turn[];
  state: Json;
  readSteps: string[];
  resultEvent?: string;
}
export interface Result {
  scope: string;
  version: number;
  value: Json;
  author: string;
  createdAt: string;
  reason: string;
}
export interface Rule {
  contextVariantId?: string;
  reasoningEffort?: string;
  name: string;
  metric: string;
  op: string;
  value: number;
  model?: string;
  caseId?: string;
  path?: string;
  severity?: 'warn' | 'block';
}
export interface Plan {
  contextVariants?: ContextVariant[];
  reasoningEfforts?: string[];
  catalog?: Binding;
  name: string;
  datasetId: string;
  models: string[];
  repetitions: number;
  mode: 'external' | 'internal';
  runSchema: Json;
  experimentSchema: Json;
  criteria: Rule[];
  instructions?: string;
}
export interface Experiment extends Plan {
  projectId?: string;
  archivedAt?: string;
  goals?: Goals;
  requireHostTarget?: boolean;
  agentSetups?: Record<string, AgentSetup>;
  catalogSnapshot?: Catalog;
  catalogTarget?: Target;
  launchHash?: string;
  id: string;
  createdAt: string;
  status: 'running' | 'grading' | 'completed' | 'review_required' | 'cancelled';
  runs: Run[];
  results: Result[];
  balance: ReturnType<typeof balance> | null;
  lease?: { leaseId: string; owner: string; principal: string; expiresAt: string };
  resultEvent?: string;
  supervisorUsage: {
    eventId: string;
    provider?: string;
    model: string;
    latencyMs: number;
    usage: unknown;
    costUsd?: number;
  }[];
  internalError?: string;
  failures: number;
  jobId?: string;
  lookups?: number;
  catalogLookups?: unknown[];
  retryAfter?: number;
}
export const now = () => new Date().toISOString();
export function assert(ok: unknown, message: string): asserts ok {
  if (!ok) throw new BadRequestException(message);
}
export function conflict(ok: unknown, message: string): asserts ok {
  if (!ok) throw new ConflictException(message);
}
export function object(x: unknown): x is Json {
  return !!x && typeof x === 'object' && !Array.isArray(x);
}
export function string(x: unknown): x is string {
  return typeof x === 'string' && x.trim().length > 0 && x.length <= 256;
}
export function fields(x: unknown, keys: string): asserts x is Json {
  assert(
    object(x) && Object.keys(x).every((k) => keys.split(' ').includes(k)),
    'Unexpected field or invalid object. Allowed: ' + keys,
  );
}
function unique(xs: unknown): xs is string[] {
  return Array.isArray(xs) && xs.every(string) && new Set(xs).size === xs.length;
}
function finite(x: unknown): x is number {
  return typeof x === 'number' && Number.isFinite(x);
}
export function dataset(d: unknown): Dataset {
  fields(d, 'name cases references projectId parentId origin');
  if (d.parentId !== undefined) assert(string(d.parentId), 'Invalid parent ID');
  if (d.origin !== undefined) {
    fields(d.origin, 'system kind id name projectId');
    const o = d.origin;
    assert(
      [o.system, o.kind, o.id, o.name].every(string) &&
        (o.projectId === undefined || string(o.projectId)),
      'Invalid dataset origin',
    );
  }
  assert(d.projectId === undefined || string(d.projectId), 'Invalid project');
  assert(
    string(d.name) && Array.isArray(d.cases) && d.cases.length > 0 && Array.isArray(d.references),
    'Invalid dataset',
  );
  const refs = new Set<string>(),
    cases = new Set<string>();
  for (const ref of d.references) {
    fields(ref, 'id steps systemPrompt availableTools');
    assert(string(ref.id) && !refs.has(ref.id) && Array.isArray(ref.steps), 'Invalid reference');
    if ('systemPrompt' in ref) {
      assert(typeof ref.systemPrompt === 'string', 'Expected reference system prompt text');
    }
    if ('availableTools' in ref) {
      assert(Array.isArray(ref.availableTools), 'Expected a list of available tools');
      const names = new Set<string>();
      for (const tool of ref.availableTools) {
        fields(tool, 'name description inputSchema');
        assert(
          string(tool.name) &&
            !names.has(tool.name) &&
            (!('description' in tool) || typeof tool.description === 'string') &&
            (!('inputSchema' in tool) || object(tool.inputSchema)),
          'Invalid or duplicate available tool',
        );
        names.add(tool.name);
      }
    }
    refs.add(ref.id);
    for (const step of ref.steps) {
      fields(step, 'tool args output control');
      if (step.control !== undefined) parse(control.omit({ output: true }), step.control);
      assert(string(step.tool) && 'args' in step && 'output' in step, 'Missing reference data');
    }
  }
  const recorded = new Map<string, string>();
  for (const c of d.cases) {
    fields(c, 'id input inputSource inputPreview title expectations plan referenceIds');
    assert(
      string(c.id) &&
        !cases.has(c.id) &&
        'input' in c &&
        'plan' in c &&
        unique(c.referenceIds) &&
        c.referenceIds.every((id) => refs.has(id)),
      'Missing case input, plan, duplicate ID or unknown reference',
    );
    checkInitialInput(c, c.referenceIds, recorded);
    cases.add(c.id);
  }
  const id = randomUUID();
  return { ...d, id, seriesId: id, version: 1, createdAt: now() } as Dataset;
}
export function schema(s: unknown): ValidateFunction {
  assert(
    object(s) && s.type === 'object' && !Object.hasOwn(s, '$async'),
    'Results require a synchronous object JSON Schema',
  );
  try {
    return new Ajv({
      strictSchema: true,
      strictTypes: false,
      ownProperties: true,
      validateFormats: false,
    }).compile(s);
  } catch {
    throw new BadRequestException('Invalid self-contained JSON Schema (draft 2020-12)');
  }
}
export function checkValue(s: Json, value: unknown): asserts value is Json {
  const validate = schema(s);
  if (!validate(value))
    throw new UnprocessableEntityException(
      validate.errors?.map((e) => e.instancePath + ' ' + e.message),
    );
}
const ops: Record<string, (x: number, y: number) => boolean> = {
  '>=': (x, y) => x >= y,
  '<=': (x, y) => x <= y,
  '==': (x, y) => x === y,
  '!=': (x, y) => x !== y,
  '>': (x, y) => x > y,
  '<': (x, y) => x < y,
};
export function experiment(p: unknown, d: Dataset, id: string): Experiment {
  fields(
    p,
    'name datasetId models reasoningEfforts contextVariants repetitions mode runSchema experimentSchema criteria instructions',
  );

  assert(
    string(p.name) &&
      p.datasetId === d.id &&
      unique(p.models) &&
      p.models.length > 0 &&
      (p.mode === 'external' || p.mode === 'internal') &&
      (p.instructions === undefined || typeof p.instructions === 'string'),
    'Invalid experiment',
  );
  const variants: (string | undefined)[] =
    p.contextVariants === undefined
      ? [undefined]
      : parse(variantsSchema, p.contextVariants, 'context variants').map((v) => v.id);
  const efforts = p.reasoningEfforts ?? ['inherit'];
  assert(
    p.reasoningEfforts !== null &&
      unique(efforts) &&
      efforts.length > 0 &&
      efforts.every((value) => effort.safeParse(value).success),
    'Invalid reasoning efforts',
  );
  assert(
    finite(p.repetitions) &&
      Number.isInteger(p.repetitions) &&
      p.repetitions > 0 &&
      p.repetitions * p.models.length * efforts.length * variants.length * d.cases.length <= 500,
    'Expected 1 to 500 runs',
  );
  schema(p.runSchema);
  schema(p.experimentSchema);
  assert(Array.isArray(p.criteria), 'Missing criteria');
  for (const rule of p.criteria) {
    fields(
      rule,
      'name metric op value severity model reasoningEffort contextVariantId caseId path',
    );
    assert(
      (p.contextVariants !== undefined ||
        !['compactions', 'offloadTurns'].includes(String(rule.metric))) &&
        string(rule.name) &&
        string(rule.op) &&
        Object.hasOwn(ops, rule.op) &&
        finite(rule.value) &&
        string(rule.metric) &&
        [
          'passRate',
          'regressions',
          'costUsd',
          'savingsPct',
          'tokens',
          'latencyP95Ms',
          'compactions',
          'offloadTurns',
          'resultRate',
        ].includes(rule.metric),
      'Invalid criterion',
    );
    assert(
      (rule.severity === undefined || rule.severity === 'warn' || rule.severity === 'block') &&
        (rule.model === undefined || (string(rule.model) && p.models.includes(rule.model))) &&
        (rule.reasoningEffort === undefined ||
          (string(rule.reasoningEffort) && efforts.includes(rule.reasoningEffort))) &&
        (rule.contextVariantId === undefined ||
          (string(rule.contextVariantId) && variants.includes(rule.contextVariantId))) &&
        (rule.caseId === undefined || d.cases.some((c) => c.id === rule.caseId)),
      'Invalid criterion scope',
    );
    assert(
      rule.metric === 'resultRate'
        ? string(rule.path) && rule.path.startsWith('/')
        : rule.path === undefined,
      'Only resultRate uses a JSON pointer',
    );
    if (['regressions', 'savingsPct'].includes(rule.metric))
      assert(
        (rule.model ?? p.models.at(-1)) !== p.models[0] ||
          (rule.reasoningEffort ?? efforts.at(-1)) !== efforts[0] ||
          (rule.contextVariantId ?? variants.at(-1)) !== variants[0],
        'Comparison requires a candidate',
      );
  }
  const runs: Run[] = [];
  for (const item of d.cases)
    for (let i = 1; i <= p.repetitions; i++)
      for (const model of p.models)
        for (const reasoningEffort of efforts)
          for (const contextVariantId of variants)
            runs.push({
              ...(contextVariantId ? { contextVariantId } : {}),
              ...(p.reasoningEfforts ? { reasoningEffort } : {}),
              id: randomUUID(),
              model,
              caseId: item.id,
              repetition: i,
              status: 'ready',
              turns: [],
              state: {},
              readSteps: [],
            });
  return {
    ...(p as unknown as Plan),
    id,
    createdAt: now(),
    runs,
    status: 'running',
    results: [],
    balance: null,
    supervisorUsage: [],
    failures: 0,
  } as Experiment;
}
export function validateUsage(u: unknown): asserts u is Usage {
  fields(u, 'inputTokens cachedTokens outputTokens costUsd latencyMs');
  assert(
    [u.inputTokens, u.outputTokens, u.cachedTokens].every(
      (v) => finite(v) && Number.isSafeInteger(v) && v >= 0,
    ) &&
      Number(u.cachedTokens) <= Number(u.inputTokens) &&
      [u.costUsd, u.latencyMs].every((v) => finite(v) && v >= 0),
    'Invalid usage',
  );
}
export function turn(run: Run, x: unknown): Turn {
  fields(x, 'id seq text calls final canEndOnWait usage visibleTools catalogId contextReport');
  if (x.contextReport !== undefined) {
    const report = parse(contextReportSchema, x.contextReport, 'context report');
    if (report.compaction?.usage) validateUsage(report.compaction.usage);
  }
  if (x.visibleTools !== undefined) assert(unique(x.visibleTools), 'Invalid visible tools');
  if (x.catalogId !== undefined) assert(string(x.catalogId), 'Invalid catalog ID');
  assert(
    string(x.id) &&
      typeof x.text === 'string' &&
      typeof x.final === 'boolean' &&
      Array.isArray(x.calls) &&
      (!x.final ||
        !x.calls.length ||
        (x.calls.length === 1 && !!run.host?.finalTool && x.calls[0]?.tool === run.host.finalTool)),
    'Invalid assistant message',
  );
  for (const c of x.calls) {
    fields(c, 'id tool args control');
    if (c.control !== undefined) parse(control, c.control);
    assert(string(c.id) && string(c.tool) && 'args' in c, 'Invalid call');
  }
  assert(
    x.canEndOnWait === undefined ||
      (x.canEndOnWait === true && !x.final && x.calls.some((c) => !c.control)),
    'Wait support requires a non-final simulated call',
  );
  assert(unique(x.calls.map((c) => c.id)), 'Duplicate call ID');
  if (x.usage !== undefined) {
    const u = x.usage;
    validateUsage(u);
  }
  const prev = run.turns.find((t) => t.id === x.id);
  if (prev) {
    const { id, seq, text, calls, final, usage } = prev;
    conflict(
      isDeepStrictEqual(
        {
          id,
          seq,
          text,
          calls,
          final,
          ...(prev.canEndOnWait ? { canEndOnWait: true } : {}),
          ...(prev.contextReport ? { contextReport: prev.contextReport } : {}),
          ...(prev.inferenceUsage ? { usage: prev.inferenceUsage } : usage ? { usage } : {}),
          ...(prev.visibleTools ? { visibleTools: prev.visibleTools } : {}),
          ...(prev.catalogId ? { catalogId: prev.catalogId } : {}),
        },
        x,
      ),
      'Turn ID reused with different content',
    );
    return prev;
  }
  conflict(
    run.status === 'ready' && x.seq === run.turns.length + 1,
    'Wait for the previous response or check the sequence',
  );
  const t = { ...x, eventId: randomUUID(), createdAt: now() } as Turn;
  // Hosts submit primary inference separately. All existing display, billing and
  // comparison paths consume the inclusive executor meter exactly once.
  if (t.contextReport?.compaction) {
    const c = t.contextReport.compaction.usage;
    const u = t.usage;
    if (u) t.inferenceUsage = u;
    t.usage =
      u && c
        ? {
            inputTokens: u.inputTokens + c.inputTokens,
            outputTokens: u.outputTokens + c.outputTokens,
            cachedTokens: u.cachedTokens + c.cachedTokens,
            costUsd: u.costUsd + c.costUsd,
            latencyMs: u.latencyMs + c.latencyMs,
          }
        : undefined;
    if (t.usage) validateUsage(t.usage);
  }
  run.turns.push(t);
  run.status = 'waiting';
  return t;
}
export function decision(x: unknown, r: Run, t: Turn): Decision {
  fields(x, 'verdict observation replies patch endOnWait');
  assert(
    x.endOnWait === undefined ||
      (typeof x.endOnWait === 'boolean' && (!x.endOnWait || t.canEndOnWait === true)),
    'Host did not offer a simulated wait on this turn',
  );
  assert(
    typeof x.verdict === 'string' &&
      ['pass', 'review', 'fail'].includes(x.verdict) &&
      typeof x.observation === 'string' &&
      x.observation.trim() &&
      Array.isArray(x.replies),
    'Invalid assessment',
  );
  assert(
    x.patch === undefined || (object(x.patch) && t.calls.length > 0),
    'State changes require calls',
  );
  for (const rep of x.replies) {
    fields(rep, 'id output source evidence assessment');
    assert(
      t.calls.some((c) => c.id === rep.id) &&
        'output' in rep &&
        (rep.assessment === undefined || object(rep.assessment)),
      'Unknown reply ID or missing output',
    );
    assert(
      rep.evidence === undefined ||
        (unique(rep.evidence) && rep.evidence.every((k) => r.readSteps.includes(k))),
      'Cite only evidence read for this run',
    );
    // Older clients omit provenance. Never infer it just because the output
    // happens to match a recorded value.
    if (rep.source !== undefined) {
      const cited = Array.isArray(rep.evidence) && rep.evidence.length > 0;
      assert(
        !t.calls.find((c) => c.id === rep.id)?.control &&
          rep.source === (cited ? 'reference' : 'synthetic'),
        'Only simulated replies have a source. Use reference with cited steps or synthetic without steps',
      );
    }
  }
  assert(
    x.replies.length === t.calls.length && unique(x.replies.map((a) => a.id)),
    'Resolve each call exactly once',
  );
  return x as unknown as Decision;
}
function pointer(obj: unknown, path: string): unknown {
  let v = obj;
  for (const part of path.slice(1).split('/')) {
    const key = part.replace(/~1/g, '/').replace(/~0/g, '~');
    if (!v || typeof v !== 'object' || !Object.hasOwn(v, key)) return undefined;
    v = (v as Json)[key];
  }
  return v;
}
export function balance(e: Experiment) {
  const efforts = e.reasoningEfforts ?? ['inherit'];
  const variants = e.contextVariants?.map((v) => v.id) ?? [undefined];
  const config = (model: string, level: string, contextVariantId?: string) => ({
    ...(contextVariantId ? { contextVariantId } : {}),
    model,
    ...(e.reasoningEfforts ? { reasoningEffort: level } : {}),
  });
  const pick = (model: string, level: string, variant: string | undefined, caseId?: string) =>
    e.runs.filter(
      (r) =>
        r.model === model &&
        r.contextVariantId === variant &&
        (r.reasoningEffort ?? 'inherit') === level &&
        (!caseId || caseId === r.caseId),
    );
  const ok = (r: Run) => r.turns.every((t) => t.decision?.verdict === 'pass');
  function totals(rows: Run[]) {
    const turns = rows.flatMap((r) => r.turns);
    const measured = turns.every((t) => t.usage);
    const sum = (field: keyof Usage) => turns.reduce((n, t) => n + (t.usage?.[field] ?? 0), 0);
    const latencies = rows
      .map((r) => r.turns.reduce((n, t) => n + (t.usage?.latencyMs ?? 0), 0))
      .sort((a, b) => a - b);
    return {
      ...(e.contextVariants
        ? {
            compactions: turns.filter((t) => t.contextReport?.compaction?.status === 'applied')
              .length,
            offloadTurns: turns.filter((t) => (t.contextReport?.offloadedMessages ?? 0) > 0).length,
          }
        : {}),
      runs: rows.length,
      passRate: (100 * rows.filter(ok).length) / rows.length,
      costUsd: measured ? sum('costUsd') : null,
      tokens: measured ? sum('inputTokens') + sum('outputTokens') : null,
      cachedTokens: measured ? sum('cachedTokens') : null,
      latencyP95Ms: measured ? latencies[Math.ceil(0.95 * latencies.length) - 1] : null,
    };
  }
  const metrics = e.models.flatMap((model) =>
    efforts.flatMap((level) =>
      variants.map((variant) => ({
        ...config(model, level, variant),
        ...totals(pick(model, level, variant)),
      })),
    ),
  );
  const checks = e.criteria.map((rule) => {
    const model = rule.model ?? e.models[e.models.length - 1];
    const level = rule.reasoningEffort ?? efforts[efforts.length - 1];
    const variant = rule.contextVariantId ?? variants.at(-1);
    const rows = pick(model, level, variant, rule.caseId),
      base = pick(e.models[0], efforts[0], variants[0], rule.caseId),
      a = totals(base),
      b = totals(rows);
    let actual: number | null;
    if (rule.metric === 'savingsPct')
      actual = a.costUsd && b.costUsd !== null ? (100 * (a.costUsd - b.costUsd)) / a.costUsd : null;
    else if (rule.metric === 'regressions')
      actual = rows.filter((r, i) => ok(base[i]) && !ok(r)).length;
    else if (rule.metric === 'resultRate') {
      const values = rows.map((r) =>
        pointer(e.results.findLast((q) => q.scope === r.id)?.value, rule.path!),
      );
      actual = values.every((v) => typeof v === 'boolean')
        ? (100 * values.filter(Boolean).length) / rows.length
        : null;
    } else actual = b[rule.metric as keyof typeof b] ?? null;
    return {
      ...rule,
      ...config(model, level, variant),
      actual,
      passed: actual !== null && ops[rule.op](actual, rule.value),
    };
  });
  return {
    metrics,
    checks,
    approved: checks.some((c) => c.severity !== 'warn')
      ? checks.every((c) => c.severity === 'warn' || c.passed)
      : null,
  };
}
