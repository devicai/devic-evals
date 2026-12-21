import {
  BadGatewayException,
  BadRequestException,
  ConflictException,
  NotFoundException,
} from '@nestjs/common';
import { createHash } from 'node:crypto';
import { z } from 'zod/v4';
import type { Dataset, Experiment, Run } from './domain';
import type { Scope } from './store';
import type { CatalogProviderConfig, ModuleConfig } from './config/config.types';

const name = z
  .string()
  .max(256)
  .refine((v) => !!v.trim());
const positive = z.number().int().positive();
export const catalogInput = z.strictObject({
  name,
  version: name,
  provider: name.optional(),
  initiallyLoaded: z.array(name),
  tools: z.array(
    z.strictObject({
      name,
      description: z.string().optional(),
      group: name.optional(),
      inputSchema: z.record(z.string(), z.unknown()).optional(),
    }),
  ),
});
export const targetSchema = z.strictObject({ kind: name, target: name });
export const catalogPlan = catalogInput.extend({
  mode: z.enum(['replay', 'dynamic']),
  target: targetSchema.optional(),
});
export const draftSchema = z.strictObject({ name, catalog: catalogPlan });
export const subsetSchema = z.array(
  z.strictObject({
    caseId: name,
    model: name.optional(),
    repetition: positive.optional(),
    tools: z.array(name),
  }),
);
export const resolveSchema = z.strictObject({
  target: targetSchema,
  snapshot: catalogInput,
});
export const control = z.strictObject({
  kind: z.enum(['search', 'load', 'remove']),
  names: z.array(name),
  source: z.enum(['recorded', 'native', 'recomputed']),
  output: z.unknown(),
});
export const catalogQuery = z.strictObject({
  op: z.enum(['summary', 'search', 'describe', 'state', 'replay']),
  query: z.string().max(2000).optional(),
  page: positive.optional(),
  limit: positive.max(25).optional(),
  names: z.array(name).min(1).max(10).optional(),
  turn: positive.optional(),
  referenceId: name.optional(),

  runId: name.optional(),
});
type Query = z.infer<typeof catalogQuery>;
export type Catalog = z.infer<typeof catalogInput> & { id: string; createdAt: string };
export type Control = z.infer<typeof control>;
export type Binding = { id: string; mode: 'dynamic' | 'replay' };
export type Target = z.infer<typeof targetSchema>;
export interface Draft {
  id: string;
  name: string;
  status: 'draft';
  createdAt: string;
  catalog: Binding;
  catalogSnapshot: Catalog;
  catalogTarget?: Target;
}
export function draft(id: string, value: unknown, cfg: ModuleConfig): Draft {
  const { name, catalog } = parse(draftSchema, value);
  const { target, mode, ...data } = catalog;
  const catalogSnapshot = freezeCatalog(id, data, cfg);
  return {
    id,
    name,
    status: 'draft',
    createdAt: catalogSnapshot.createdAt,
    catalogSnapshot,
    catalog: { id: catalogSnapshot.id, mode },
    ...(target ? { catalogTarget: target } : {}),
  };
}
export function bindTarget(e: Experiment, target: Target) {
  for (const other of [e.catalogTarget, ...e.runs.map((r) => r.host)]) {
    if (other && (other.kind !== target.kind || other.target !== target.target))
      throw new ConflictException('Different experiment target');
  }
  e.catalogTarget = target;
}
export function setSubsets(e: Experiment, value: unknown) {
  const rules = parse(subsetSchema, value);
  if (!e.catalogSnapshot)
    throw new BadRequestException('Tool subsets require an experiment catalog');
  const known = new Set(e.catalogSnapshot.tools.map((t) => t.name));
  for (const rule of rules) {
    const matches = e.runs.filter(
      (r) =>
        r.caseId === rule.caseId &&
        (!rule.model || rule.model === r.model) &&
        (!rule.repetition || rule.repetition === r.repetition),
    );
    if (
      !matches.length ||
      new Set(rule.tools).size !== rule.tools.length ||
      rule.tools.some((n) => !known.has(n))
    )
      throw new BadRequestException('Unknown run, duplicate or unknown tool in subset');
    for (const r of matches) {
      if (r.toolSubset) throw new BadRequestException('Overlapping tool subsets');
      r.toolSubset = rule.tools;
    }
  }
}
export function effectiveCatalog(e: Experiment | Draft, r?: Run): Catalog {
  const c = e.catalogSnapshot;
  if (!c || c.id !== e.catalog?.id) throw new NotFoundException('Experiment has no catalog');
  if (!r?.toolSubset) return c;
  const allowed = new Set(r.toolSubset);
  return {
    ...c,
    tools: c.tools.filter((t) => allowed.has(t.name)),
    initiallyLoaded: c.initiallyLoaded.filter((n) => allowed.has(n)),
  };
}
export type BoundRun = { e: Experiment; d: Dataset; r: Run };

export function parse<T>(schema: z.ZodType<T>, value: unknown, subject = 'catalog data'): T {
  const result = schema.safeParse(value);
  if (!result.success)
    throw new BadRequestException(
      'Invalid ' + subject + ' at ' + result.error.issues[0].path.join('.'),
    );
  return result.data;
}

export function freezeCatalog(experimentId: string, value: unknown, config: ModuleConfig): Catalog {
  const body = parse(catalogInput, value);
  const names = new Set(body.tools.map((t) => t.name));
  if (
    names.size !== body.tools.length ||
    body.initiallyLoaded.some((n) => !names.has(n)) ||
    new Set(body.initiallyLoaded).size !== body.initiallyLoaded.length
  )
    throw new BadRequestException('Duplicate or unknown tool');
  if (
    body.provider &&
    body.provider !== 'local' &&
    !Object.hasOwn(config.catalogProviders ?? {}, body.provider)
  )
    throw new BadRequestException('Unknown catalog provider');
  const id = createHash('sha256')
    .update(JSON.stringify([experimentId, body]))
    .digest('hex');
  return { ...body, id, createdAt: new Date().toISOString() };
}

export function summary(c: Catalog) {
  return {
    id: c.id,
    name: c.name,
    version: c.version,
    provider: c.provider ?? 'local',
    createdAt: c.createdAt,
    totalTools: c.tools.length,
    initiallyLoaded: c.initiallyLoaded,
    groups: [...new Set(c.tools.map((t) => t.group).filter(Boolean))].slice(0, 30),
  };
}

function history(id: string, b: BoundRun, referenceId?: string) {
  if (referenceId) {
    const ref = b.d.references.find((ref) => ref.id === referenceId);
    const item = b.d.cases.find((c) => c.id === b.r.caseId);
    if (!ref || !item?.referenceIds.includes(referenceId))
      throw new NotFoundException('Reference not found');
    return ref.steps.map((step, i) => ({
      seq: i + 1,
      visibleTools: undefined as string[] | undefined,
      calls: [step],
    }));
  }
  if (b.e.catalog?.id !== id && !b.r.turns.some((t) => t.catalogId === id))
    throw new NotFoundException('Run catalog not found');
  return b.r.turns.filter((t) => (t.catalogId ?? b.e.catalog?.id) === id);
}

export function replayPages(c: Catalog, b: BoundRun) {
  const item = b.d.cases.find((x) => x.id === b.r.caseId)!;
  const refs = b.d.references.filter((x) => item.referenceIds.includes(x.id));
  const selected = (item.plan as { replayReferenceId?: string } | null)?.replayReferenceId;
  const ref = selected
    ? refs.find((x) => x.id === selected)
    : refs.length === 1
      ? refs[0]
      : undefined;
  if (!ref) return [];
  return ref.steps.flatMap((step, i) =>
    step.control?.kind === 'search' &&
    step.control.source === 'recorded' &&
    step.control.names.every((n) => c.tools.some((t) => t.name === n))
      ? [
          {
            referenceId: ref.id,
            position: i + 1,
            args: step.args,
            names: step.control.names,
            output: step.output,
          },
        ]
      : [],
  );
}

function words(s: string) {
  return s
    .toLowerCase()
    .split(/[^\p{L}\p{N}]+/u)
    .filter(Boolean);
}

export interface ToolCatalogProvider {
  rank(c: Catalog, query: string, scope: Scope): Promise<string[]>;
}

export class LocalCatalogProvider implements ToolCatalogProvider {
  async rank(c: Catalog, query: string) {
    const terms = [...new Set(words(query))];
    if (!terms.length) return c.tools.map((t) => t.name);
    return c.tools
      .map((t) => {
        const primary = words(t.name),
          secondary = words((t.group ?? '') + ' ' + (t.description ?? ''));
        const score = terms.reduce(
          (s, w) => s + (primary.includes(w) ? 4 : secondary.includes(w) ? 1 : 0),
          0,
        );
        return { name: t.name, score };
      })
      .filter((t) => t.score)
      .sort((a, b) => b.score - a.score)
      .map((t) => t.name);
  }
}

// Only administrator-configured endpoints receive a compact index. Never send schemas,
// prompts, API client credentials, history or tool requests to a ranker.
export class HttpCatalogProvider implements ToolCatalogProvider {
  constructor(private readonly config: CatalogProviderConfig) {}
  async rank(c: Catalog, query: string, scope: Scope) {
    try {
      const result = await fetch(this.config.endpoint, {
        method: 'POST',
        redirect: 'error',
        signal: AbortSignal.timeout(20000),
        headers: {
          'content-type': 'application/json',
          ...(this.config.auth === 'bearer'
            ? { authorization: 'Bearer ' + this.config.apiKey }
            : { 'x-api-key': this.config.apiKey }),
        },
        body: JSON.stringify({
          scope,
          catalogId: c.id,
          query,
          tools: c.tools.map(({ name, description, group }) => ({
            name,
            description: description?.slice(0, 600),
            group,
          })),
        }),
      });
      if (!result.ok) throw Error();
      const raw = (await result.json()) as { names?: unknown; data?: { names: unknown } };
      const ordered = z.array(name).parse(raw.names ?? raw.data?.names);
      const known = new Set(c.tools.map((t) => t.name));
      if (ordered.some((n) => !known.has(n))) throw Error();
      return [...new Set(ordered)];
    } catch {
      throw new BadGatewayException('Catalog provider unavailable or returned invalid results');
    }
  }
}

export async function inspectCatalog(
  c: Catalog,
  q: Query,
  scope: Scope,
  cfg: ModuleConfig,
  b?: BoundRun,
) {
  if (b) c = effectiveCatalog(b.e, b.r);
  if (q.op === 'summary') return summary(c);
  if (q.op === 'describe') {
    if (!q.names) throw new BadRequestException('Specify up to ten names');
    const tools = c.tools.filter((t) => q.names!.includes(t.name));
    if (tools.length !== new Set(q.names).size) throw new NotFoundException('Unknown catalog tool');
    return { catalogId: c.id, tools };
  }
  if (q.op === 'search') {
    const provider = c.provider ?? 'local',
      page = q.page ?? 1,
      limit = q.limit ?? 10;
    const external = cfg.catalogProviders?.[provider];
    if (provider !== 'local' && (!external || !Object.hasOwn(cfg.catalogProviders!, provider)))
      throw new BadGatewayException('Catalog provider unavailable');
    const implementation: ToolCatalogProvider =
      provider === 'local' ? new LocalCatalogProvider() : new HttpCatalogProvider(external!);
    const names = await implementation.rank(c, q.query ?? '', scope);
    const index = new Map(c.tools.map((t) => [t.name, t]));
    return {
      catalogId: c.id,
      provider,
      source: 'recomputed',
      page,
      total: names.length,
      tools: names.slice((page - 1) * limit, page * limit).map((n) => {
        const { name, description, group } = index.get(n)!;
        return { name, description: description?.slice(0, 400), group };
      }),
    };
  }
  if (!b || !q.turn)
    throw new BadRequestException('State and replay require run context and a turn');
  const turns = history(c.id, b, q.referenceId);
  const current = turns.find((t) => t.seq === q.turn);
  if (!current) throw new NotFoundException('Turn not found');
  if (q.op === 'replay') {
    const searches = current.calls
      .filter((x) => x.control?.kind === 'search')
      .map((x) => ({
        args: x.args,
        names: x.control!.names,
        output: 'output' in x ? x.output : x.control!.output,
        source: x.control!.source,
      }));
    if (!searches.length) throw new NotFoundException('No recorded search at this turn');
    return { turn: q.turn, searches };
  }
  // The target's initial tools are never evidence about an earlier execution.
  const reference = q.referenceId
    ? b.d.references.find((ref) => ref.id === q.referenceId)
    : undefined;
  const initial = reference
    ? reference.availableTools?.map((tool) => tool.name)
    : c.initiallyLoaded;
  let loaded = new Set(initial ?? []);
  const discovered = new Set<string>();
  for (const t of turns) {
    if (t.visibleTools) loaded = new Set(t.visibleTools);
    if (t.seq >= q.turn) break;
    for (const { control } of t.calls) {
      if (!control) continue;
      for (const tool of control.names) {
        if (control.kind === 'load') loaded.add(tool);
        else if (control.kind === 'search') discovered.add(tool);
        else {
          loaded.delete(tool);
          discovered.delete(tool);
        }
      }
    }
  }
  return {
    catalogId: c.id,
    beforeTurn: q.turn,
    ...(reference ? { referenceId: reference.id, initialToolsKnown: initial !== undefined } : {}),
    loaded: [...loaded],
    discovered: [...discovered],
  };
}
