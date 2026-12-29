import { verdictCounts } from './verdicts';
import { billing } from './billing';
import {
  Injectable,
  NotFoundException,
  PayloadTooLargeException,
  ConflictException,
} from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Schema } from 'mongoose';
import { createHash } from 'node:crypto';
import { isDeepStrictEqual } from 'node:util';
import type { Project } from './projects';
import { Dataset, Experiment, assert, conflict } from './domain';

export type Scope = Record<string, string>;
import type { Catalog, Draft } from './catalog';
type Kind = 'projects' | 'datasets' | 'experiments' | 'drafts' | 'catalogs';
interface Entry {
  _id: string;
  kind: Kind;
  scope: string;
  revision: number;
  payload: string;
  projectId?: string;
  archivedAt?: string;
  created: string;
  internal: boolean;
  status: string;
  retryAfter: number;
}
export const EntrySchema = new Schema<Entry>(
  {
    _id: String,
    kind: String,
    scope: String,
    revision: Number,
    payload: String,
    projectId: String,
    archivedAt: String,
    created: String,
    internal: Boolean,
    status: String,
    retryAfter: Number,
  },
  { versionKey: false },
);
EntrySchema.index({ kind: 1, scope: 1, created: -1, _id: -1 });
EntrySchema.index({ kind: 1, scope: 1, projectId: 1, created: -1 });
EntrySchema.index({ internal: 1, status: 1, retryAfter: 1 });
export function key(scope: Scope) {
  return JSON.stringify(Object.entries(scope).sort(([a], [b]) => a.localeCompare(b)));
}
export function launchId(scope: Scope, token: string) {
  return createHash('sha256')
    .update(JSON.stringify([key(scope), token]))
    .digest('hex');
}
function contents(v: Dataset | Experiment | Draft | Project) {
  const payload = JSON.stringify(v);
  if (Buffer.byteLength(payload) > 12 * 1024 * 1024)
    throw new PayloadTooLargeException('Snapshot exceeds 12 MiB. Split this experiment.');
  const internal =
    'mode' in v &&
    v.mode === 'internal' &&
    (v.status === 'grading' ||
      v.runs.some((run) => run.status === 'waiting' || run.status === 'grading'));
  return {
    payload,
    ...('projectId' in v && v.projectId ? { projectId: v.projectId } : {}),
    ...('archivedAt' in v && v.archivedAt ? { archivedAt: v.archivedAt } : {}),
    internal,
    status: 'status' in v ? v.status : 'frozen',
    retryAfter: 'retryAfter' in v ? (v.retryAfter ?? 0) : 0,
  };
}
export function checkPage(limit: number, offset: number, includeArchived: string) {
  assert(includeArchived === 'false' || includeArchived === 'true', 'Invalid archive filter');
  assert(
    Number.isSafeInteger(limit) &&
      limit > 0 &&
      limit <= 100 &&
      Number.isSafeInteger(offset) &&
      offset >= 0,
    'Invalid pagination',
  );
}
@Injectable()
export class Store {
  constructor(@InjectModel('Entry') private readonly entries: Model<Entry>) {}
  async create<T extends Dataset | Experiment | Draft | Project>(
    kind: Exclude<Kind, 'catalogs'>,
    s: Scope,
    value: T,
  ) {
    try {
      await this.entries.create({
        ...s,
        _id: value.id,
        scope: key(s),
        kind,
        revision: 0,
        created: value.createdAt,
        ...contents(value),
      });
      return value;
    } catch (error) {
      if ((error as { code?: number }).code !== 11000 || kind === 'projects') throw error;
      if (kind === 'datasets') {
        const current = await this.getDataset(s, value.id);
        conflict(
          !!current.parentId &&
            isDeepStrictEqual(current, { ...value, createdAt: current.createdAt }),
          'Dataset already revised. Reload the latest version.',
        );
        return current as T;
      }
      if (kind === 'drafts') {
        const current = await this.owner(s, value.id);
        const input = value as Draft;
        conflict(
          current.status === 'draft' &&
            current.name === input.name &&
            isDeepStrictEqual(current.catalog, input.catalog) &&
            isDeepStrictEqual(current.catalogTarget, input.catalogTarget),
          'Experiment ID already used',
        );
        return current as T;
      }
      const current = await this.getExperiment(s, value.id);
      if (current.launchHash) {
        conflict(
          current.launchHash === (value as Experiment).launchHash,
          'Idempotency key already used with a different plan',
        );
        return current as T;
      }
      for (const k of [
        'name',
        'datasetId',
        'catalog',
        'mode',
        'models',
        'repetitions',
        'runSchema',
        'experimentSchema',
        'criteria',
        'instructions',
      ] as const) {
        conflict(
          isDeepStrictEqual(current[k], (value as Experiment)[k]),
          'Idempotency key already used with a different plan',
        );
      }
      return current as T;
    }
  }
  async owner(s: Scope, id: string): Promise<Draft | Experiment> {
    const row = await this.entries
      .findOne({ _id: id, scope: key(s), kind: { $in: ['drafts', 'experiments'] } })
      .lean();
    if (!row) throw new NotFoundException('Experiment not found');
    return this.hydrate(s, JSON.parse(row.payload));
  }
  async activate(s: Scope, e: Experiment) {
    const updated = await this.entries.updateOne(
      { _id: e.id, scope: key(s), kind: 'drafts' },
      { $set: { kind: 'experiments', ...contents(e) }, $inc: { revision: 1 } },
    );
    if (updated.modifiedCount === 1) return e;
    const current = await this.getExperiment(s, e.id);
    conflict(current.launchHash === e.launchHash, 'Draft already launched with a different plan');
    return current;
  }
  async list(
    kind: 'projects' | 'datasets' | 'experiments',
    s: Scope,
    limit = 20,
    offset = 0,
    includeArchived = 'false',
    projectId?: string,
  ) {
    checkPage(limit, offset, includeArchived);
    assert(
      projectId === undefined || (typeof projectId === 'string' && !!projectId.trim()),
      'Invalid project filter',
    );
    const hidden =
      kind !== 'projects' && includeArchived !== 'true'
        ? await this.entries.distinct('_id', {
            kind: 'projects',
            scope: key(s),
            archivedAt: { $exists: true },
          })
        : [];
    const filter = {
      kind,
      scope: key(s),
      ...(includeArchived === 'true' ? {} : { archivedAt: { $exists: false } }),
      ...(projectId ? { projectId } : {}),
      ...(hidden.length ? { $and: [{ projectId: { $nin: hidden } }] } : {}),
    };
    const total = await this.entries.countDocuments(filter);
    const data = [];
    for await (const entry of this.entries
      .find(filter)
      .sort({ created: -1, _id: -1 })
      .skip(offset)
      .limit(limit)
      .lean()
      .cursor()) {
      const x = JSON.parse(entry.payload);
      if (kind === 'projects') {
        data.push(x as Project);
        continue;
      }
      data.push({
        ...(x.archivedAt ? { archivedAt: x.archivedAt } : {}),
        ...(x.projectId ? { projectId: x.projectId } : {}),
        id: x.id,
        name: x.name,
        createdAt: x.createdAt,
        ...(kind === 'datasets'
          ? {
              seriesId: x.seriesId ?? x.id,
              version: x.version ?? 1,
              ...(x.origin && { origin: x.origin }),
              ...(x.parentId && { parentId: x.parentId }),
              cases: x.cases.length,
              references: x.references.length,
              origins: [
                ...new Set((x as Dataset).cases.map((c) => c.inputSource?.kind ?? 'unknown')),
              ],
            }
          : {
              mode: x.mode,
              runs: x.runs.length,
              completed: (x as Experiment).runs.filter((r) => r.status === 'completed').length,
              verdicts: verdictCounts(x as Experiment),
              costUsd: billing(x).combined.costUsd,
              status: x.status,
              models: x.models,
              ...(x.contextVariants
                ? { contextVariants: x.contextVariants.map(({ id }: { id: string }) => ({ id })) }
                : {}),
              ...(x.reasoningEfforts ? { reasoningEfforts: x.reasoningEfforts } : {}),
              datasetId: x.datasetId,
            }),
      });
    }
    return { data, pagination: { total, offset, limit, hasMore: offset + data.length < total } };
  }
  private async find(kind: Kind, s: Scope, id: string) {
    const entry = await this.entries.findOne({ _id: id, scope: key(s), kind }).lean();
    if (!entry) throw new NotFoundException('Resource not found');
    return entry;
  }
  // Compatibility for experiments written before snapshots were embedded.
  // Legacy IDs are resolved only through their owning experiment.
  private async hydrate<T extends Draft | Experiment>(s: Scope, e: T): Promise<T> {
    if (e.catalog && !e.catalogSnapshot) {
      const legacy: Catalog = JSON.parse((await this.find('catalogs', s, e.catalog.id)).payload);
      e.catalogSnapshot = legacy;
    }
    return e;
  }
  async getProject(s: Scope, id: string): Promise<Project> {
    return JSON.parse((await this.find('projects', s, id)).payload);
  }
  async edit<K extends 'projects' | 'datasets' | 'experiments', T>(
    kind: K,
    s: Scope,
    id: string,
    apply: (item: { projects: Project; datasets: Dataset; experiments: Experiment }[K]) => T,
  ): Promise<T> {
    for (let i = 0; i < 8; i++) {
      const entry = await this.find(kind, s, id);
      const item = JSON.parse(entry.payload);
      if (kind === 'experiments') await this.hydrate(s, item);
      const result = apply(item);
      const next = contents(item);
      if (next.payload === entry.payload) return result;
      const updated = await this.entries.updateOne(
        { _id: id, scope: entry.scope, kind, revision: entry.revision },
        {
          $set: next,
          $inc: { revision: 1 },
          $unset: {
            ...(!item.archivedAt ? { archivedAt: 1 } : {}),
            ...(!item.projectId ? { projectId: 1 } : {}),
          },
        },
      );
      if (updated.modifiedCount === 1) return result;
    }
    throw new ConflictException('Concurrent changes. Retry with the same identity.');
  }
  async getDataset(s: Scope, id: string): Promise<Dataset> {
    const item = JSON.parse((await this.find('datasets', s, id)).payload);
    return { seriesId: id, version: 1, ...item };
  }
  async launched(s: Scope, id: string, hash: string) {
    const row = await this.entries.findOne({ _id: id, scope: key(s), kind: 'experiments' }).lean();
    if (!row) return;
    const existing: Experiment = JSON.parse(row.payload);
    if (!existing.launchHash) return;
    conflict(existing.launchHash === hash, 'Idempotency key already used with a different plan');
    return this.hydrate(s, existing);
  }
  async getExperiment(s: Scope, id: string): Promise<Experiment> {
    return this.hydrate<Experiment>(s, JSON.parse((await this.find('experiments', s, id)).payload));
  }
  // Retry pure mutations only. Never invoke providers or connectors in a retryable callback.
  async change<T>(s: Scope, id: string, apply: (e: Experiment) => T): Promise<T> {
    return this.edit('experiments', s, id, apply);
  }
  async *work() {
    const query = this.entries
      .find(
        {
          internal: true,
          status: { $in: ['running', 'grading'] },
          retryAfter: { $lte: Date.now() },
        },
        { _id: 1, scope: 1 },
      )
      .lean();
    for await (const entry of query.cursor()) {
      yield { id: String(entry._id), scope: Object.fromEntries(JSON.parse(entry.scope)) as Scope };
    }
  }
}
