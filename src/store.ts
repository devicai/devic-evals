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
import { Dataset, Experiment, assert, conflict } from './domain';

export type Scope = Record<string, string>;
import type { Catalog } from './catalog';
type Kind = 'datasets' | 'experiments' | 'catalogs';
interface Entry {
  _id: string;
  kind: Kind;
  scope: string;
  revision: number;
  payload: string;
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
    created: String,
    internal: Boolean,
    status: String,
    retryAfter: Number,
  },
  { versionKey: false },
);
EntrySchema.index({ kind: 1, scope: 1, created: -1, _id: -1 });
EntrySchema.index({ internal: 1, status: 1, retryAfter: 1 });
export function key(scope: Scope) {
  return JSON.stringify(Object.entries(scope).sort(([a], [b]) => a.localeCompare(b)));
}
export function launchId(scope: Scope, token: string) {
  return createHash('sha256')
    .update(JSON.stringify([key(scope), token]))
    .digest('hex');
}
function contents(v: Dataset | Experiment | Catalog) {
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
    internal,
    status: 'status' in v ? v.status : 'frozen',
    retryAfter: 'retryAfter' in v ? (v.retryAfter ?? 0) : 0,
  };
}
@Injectable()
export class Store {
  constructor(@InjectModel('Entry') private readonly entries: Model<Entry>) {}
  async create<T extends Dataset | Experiment | Catalog>(kind: Kind, s: Scope, value: T) {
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
      if (kind === 'catalogs' && (error as { code?: number }).code === 11000)
        return (await this.getCatalog(s, value.id)) as T;
      if ((error as { code?: number }).code !== 11000 || kind !== 'experiments') throw error;
      const current = await this.getExperiment(s, value.id);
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
  async list(kind: Kind, s: Scope, limit = 20, offset = 0) {
    assert(
      Number.isSafeInteger(limit) &&
        limit > 0 &&
        limit <= 100 &&
        Number.isSafeInteger(offset) &&
        offset >= 0,
      'Invalid pagination',
    );
    const filter = { kind, scope: key(s) };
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
      data.push({
        id: x.id,
        name: x.name,
        createdAt: x.createdAt,
        ...(kind === 'catalogs'
          ? { version: x.version, totalTools: x.tools.length, provider: x.provider ?? 'local' }
          : kind === 'datasets'
            ? { cases: x.cases.length, references: x.references.length }
            : { mode: x.mode, status: x.status, models: x.models, datasetId: x.datasetId }),
      });
    }
    return { data, pagination: { total, offset, limit, hasMore: offset + data.length < total } };
  }
  private async find(kind: Kind, s: Scope, id: string) {
    const entry = await this.entries.findOne({ _id: id, scope: key(s), kind }).lean();
    if (!entry) throw new NotFoundException('Resource not found');
    return entry;
  }
  async getCatalog(s: Scope, id: string): Promise<Catalog> {
    return JSON.parse((await this.find('catalogs', s, id)).payload);
  }
  async getDataset(s: Scope, id: string): Promise<Dataset> {
    return JSON.parse((await this.find('datasets', s, id)).payload);
  }
  async getExperiment(s: Scope, id: string): Promise<Experiment> {
    return JSON.parse((await this.find('experiments', s, id)).payload);
  }
  // Retry pure mutations only. Never invoke providers or connectors in a retryable callback.
  async change<T>(s: Scope, id: string, apply: (e: Experiment) => T): Promise<T> {
    for (let i = 0; i < 8; i++) {
      const entry = await this.find('experiments', s, id);
      const e: Experiment = JSON.parse(entry.payload);
      const result = apply(e);
      const next = contents(e);
      if (next.payload === entry.payload) return result;
      const updated = await this.entries.updateOne(
        { _id: id, scope: entry.scope, revision: entry.revision },
        { $set: next, $inc: { revision: 1 } },
      );
      if (updated.modifiedCount === 1) return result;
    }
    throw new ConflictException('Concurrent changes. Retry with the same identity.');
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
