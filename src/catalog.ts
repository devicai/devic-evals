import {
  BadGatewayException,
  BadRequestException,
  ForbiddenException,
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
export const binding = z.strictObject({ id: name, mode: z.enum(['replay', 'dynamic']) });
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
  experimentId: name.optional(),
  runId: name.optional(),
});
type Query = z.infer<typeof catalogQuery>;
export type Catalog = z.infer<typeof catalogInput> & { id: string; createdAt: string };
export type Control = z.infer<typeof control>;
export type Binding = z.infer<typeof binding>;
export type BoundRun = { e: Experiment; d: Dataset; r: Run };

export function parse<T>(schema: z.ZodType<T>, value: unknown): T {
  const result = schema.safeParse(value);
  if (!result.success)
    throw new BadRequestException(
      'Invalid catalog data at ' + result.error.issues[0].path.join('.'),
    );
  return result.data;
}

export function freezeCatalog(scope: Scope, value: unknown, config: ModuleConfig): Catalog {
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
    .update(JSON.stringify([Object.entries(scope).sort(), body]))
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

export function allowedCatalogs({ e, d, r }: BoundRun) {
  const refs = d.cases.find((c) => c.id === r.caseId)!.referenceIds;
  return new Set(
    [
      e.catalog?.id,
      ...r.turns.map((t) => t.catalogId),
      ...d.references.filter((ref) => refs.includes(ref.id)).map((ref) => ref.catalogId),
    ].filter(Boolean),
  );
}

// Keep action history separate from immutable definitions so a catalog is reusable.
function history(id: string, b: BoundRun, referenceId?: string) {
  if (referenceId) {
    const ref = b.d.references.find((ref) => ref.id === referenceId && ref.catalogId === id);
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
  const refs = b.d.references.filter(
    (x) => x.catalogId === c.id && item.referenceIds.includes(x.id),
  );
  const selected = (item.plan as { replayReferenceId?: string } | null)?.replayReferenceId;
  const ref = selected
    ? refs.find((x) => x.id === selected)
    : refs.length === 1
      ? refs[0]
      : undefined;
  if (!ref) return [];
  return ref.steps.flatMap((step, i) =>
    step.control?.kind === 'search' && step.control.source === 'recorded'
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
  if (b && !allowedCatalogs(b).has(c.id)) throw new ForbiddenException('Catalog outside this case');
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
  let loaded = new Set(c.initiallyLoaded);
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
  return { catalogId: c.id, beforeTurn: q.turn, loaded: [...loaded], discovered: [...discovered] };
}
