import {
  catalogQuery,
  freezeCatalog,
  inspectCatalog,
  parse,
  replayPages,
  summary,
  type BoundRun,
} from './catalog';
import { createHash } from 'node:crypto';
import { Inject, Injectable, ForbiddenException } from '@nestjs/common';
import { Actor, Role } from './access';
import { billing, externalResponse } from './billing';
import { setTimeout as delay } from 'node:timers/promises';
import { Store, launchId } from './store';
import { CONFIG } from './config/config.loader';
import { ModuleConfig } from './config/config.types';
import {
  assert,
  conflict,
  now,
  fields,
  string,
  dataset,
  experiment,
  Experiment,
  turn,
} from './domain';
import {
  active,
  cancel,
  claim,
  lease,
  pending,
  context,
  evidence,
  findRun,
  output,
  revise,
  view,
} from './session';

export const permissions = {
  createCatalog: ['author'],
  catalogs: ['author', 'reader'],
  queryCatalog: ['author', 'reader', 'supervisor'],
  hostCatalog: ['host'],
  createDataset: ['author'],
  datasets: ['author', 'reader'],
  dataset: ['author', 'reader'],
  launch: ['author'],
  experiments: ['author', 'reader', 'supervisor', 'host'],
  experiment: ['author', 'reader', 'supervisor'],
  cancel: ['author'],
  retry: ['author'],
  input: ['host'],
  submit: ['host'],
  output: ['host'],
  claim: ['supervisor'],
  renew: ['supervisor'],
  release: ['supervisor'],
  next: ['supervisor'],
  context: ['supervisor'],
  evidence: ['supervisor'],
  respond: ['supervisor'],
  results: ['supervisor', 'author', 'reader'],
  revise: ['author', 'supervisor'],
} satisfies Record<string, Role[]>;
@Injectable()
export class Evaluations {
  constructor(
    private db: Store,
    @Inject(CONFIG) private cfg: ModuleConfig,
  ) {}
  private get ttl() {
    return (this.cfg.leaseSeconds ?? 120) * 1000;
  }

  async createCatalog(a: Actor, body: unknown) {
    const c = freezeCatalog(a.scope, body, this.cfg);
    return summary(await this.db.create('catalogs', a.scope, c));
  }
  catalogs(a: Actor, limit = '20', offset = '0') {
    return this.db.list('catalogs', a.scope, +limit, +offset);
  }
  async queryCatalog(a: Actor, id: string, body: unknown) {
    const q = parse(catalogQuery, body);
    const needsLease = !a.roles.includes('author') && !a.roles.includes('reader');
    let bound: BoundRun | undefined;
    if (q.experimentId || q.runId || needsLease) {
      assert(q.experimentId && q.runId, 'Specify experimentId and runId');
      const e = await this.db.getExperiment(a.scope, q.experimentId);
      if (needsLease) lease(e, a.name, a.lease);
      bound = { e, r: findRun(e, q.runId), d: await this.db.getDataset(a.scope, e.datasetId) };
    }
    return inspectCatalog(await this.db.getCatalog(a.scope, id), q, a.scope, this.cfg, bound);
  }
  async hostCatalog(a: Actor, id: string, run: string) {
    const e = await this.db.getExperiment(a.scope, id);
    active(e);
    const r = findRun(e, run);
    assert(e.catalog, 'No catalog configured');
    const c = await this.db.getCatalog(a.scope, e.catalog.id);
    const d = await this.db.getDataset(a.scope, e.datasetId);
    return {
      id: c.id,
      mode: e.catalog.mode,
      tools: c.tools,
      initiallyLoaded: c.initiallyLoaded,
      searches: e.catalog.mode === 'replay' ? replayPages(c, { d, e, r }) : [],
    };
  }
  async createDataset(a: Actor, body: unknown) {
    const d = dataset(body);
    for (const id of new Set(d.references.map((r) => r.catalogId)))
      if (id) await this.db.getCatalog(a.scope, id);
    return this.db.create('datasets', a.scope, d);
  }
  datasets(a: Actor, limit = '20', offset = '0') {
    return this.db.list('datasets', a.scope, +limit, +offset);
  }
  dataset(a: Actor, id: string) {
    return this.db.getDataset(a.scope, id);
  }

  async launch(a: Actor, body: unknown, token: string) {
    assert(string(token), 'Idempotency-Key required');
    assert(
      typeof body === 'object' && body && 'datasetId' in body && string(body.datasetId),
      'Missing datasetId',
    );
    const d = await this.db.getDataset(a.scope, body.datasetId);
    const e = experiment(body, d, launchId(a.scope, token));
    if (e.catalog) await this.db.getCatalog(a.scope, e.catalog.id);
    assert(
      e.mode === 'external' || this.cfg.supervisor?.enabled,
      'Internal supervisor is disabled',
    );
    return view(await this.db.create('experiments', a.scope, e));
  }
  experiments(a: Actor, limit = '20', offset = '0') {
    return this.db.list('experiments', a.scope, +limit, +offset);
  }
  async experiment(a: Actor, id: string) {
    const e = await this.db.getExperiment(a.scope, id);
    return { ...view(e), billing: billing(e) };
  }
  cancel(a: Actor, id: string) {
    return this.db.change(a.scope, id, (e) => {
      cancel(e);
      return { status: e.status };
    });
  }
  retry(a: Actor, id: string) {
    return this.db.change(a.scope, id, (e) => {
      assert(e.mode === 'internal' && e.failures >= 3 && pending(e), 'No failed worker to resume');
      e.failures = 0;
      delete e.retryAfter;
      delete e.internalError;
      return { status: e.status };
    });
  }
  async input(a: Actor, id: string, run: string) {
    const e = await this.db.getExperiment(a.scope, id);
    active(e);
    const r = findRun(e, run);
    const d = await this.db.getDataset(a.scope, e.datasetId);
    return {
      input: context(e, d, r).input,
      model: r.model,
      ...(e.catalog ? { catalog: e.catalog } : {}),
    };
  }
  // Bind once, under the same optimistic lock as turn submission. The host
  // supplies a random capability per invocation, never exposed in the trace.
  start(a: Actor, id: string, run: string, body: unknown, key: string) {
    fields(body, 'executionId kind target provider model finalTool');
    const { executionId, kind, target, provider, model, finalTool } = body;
    assert(
      string(executionId) &&
        string(kind) &&
        string(target) &&
        string(provider) &&
        string(model) &&
        (finalTool === undefined || string(finalTool)),
      'Invalid host identity',
    );
    assert(string(key) && key.length >= 32, 'Missing host capability');
    const keyDigest = createHash('sha256').update(key).digest('hex');
    return this.db.change(a.scope, id, (e) => {
      active(e);
      const r = findRun(e, run);
      conflict(!r.host && !r.turns.length && r.status === 'ready', 'Run already started');
      r.host = {
        executionId,
        kind,
        target,
        provider,
        model,
        ...(typeof finalTool === 'string' ? { finalTool } : {}),
        keyDigest,
        startedAt: now(),
      };
      return { started: true };
    });
  }

  async submit(a: Actor, id: string, run: string, body: unknown, key?: string) {
    if (body && typeof body === 'object' && 'catalogId' in body && string(body.catalogId))
      await this.db.getCatalog(a.scope, body.catalogId);
    return this.db.change(a.scope, id, (e) => {
      const r = findRun(e, run);
      if (r.host && (!key || createHash('sha256').update(key).digest('hex') !== r.host.keyDigest))
        throw new ForbiddenException('Reserved for another host');
      const t = turn(r, body);
      if (e.catalog && t.catalogId)
        conflict(t.catalogId === e.catalog.id, 'Different catalog version');
      return { id: t.id, seq: t.seq };
    });
  }
  async output(a: Actor, id: string, run: string, turnId: string) {
    const e = await this.db.getExperiment(a.scope, id);
    return output(findRun(e, run), turnId);
  }

  claim(a: Actor, id: string, body: unknown) {
    fields(body, 'owner');
    assert(string(body.owner), 'Owner required');
    return this.db.change(a.scope, id, (e) => claim(e, a.name, String(body.owner), this.ttl));
  }
  renew(a: Actor, id: string) {
    return this.db.change(a.scope, id, (e) => {
      const l = lease(e, a.name, a.lease);
      l.expiresAt = new Date(Date.now() + this.ttl).toISOString();
      return { leaseId: l.leaseId, expiresAt: l.expiresAt };
    });
  }
  release(a: Actor, id: string) {
    return this.db.change(a.scope, id, (e) => {
      lease(e, a.name, a.lease);
      delete e.lease;
      return { released: true };
    });
  }

  async next(a: Actor, id: string, wait = '0') {
    assert(Number.isInteger(+wait) && +wait >= 0 && +wait <= 25, 'wait must be 0 to 25 seconds');
    const end = Date.now() + 1000 * Number(wait);
    for (;;) {
      const e = await this.db.getExperiment(a.scope, id);
      if (e.status === 'cancelled') return { status: e.status };
      lease(e, a.name, a.lease);
      const event = pending(e);
      if (event) return event;
      if (e.status !== 'running' || Date.now() >= end)
        return { status: e.status === 'running' ? 'idle' : e.status };
      await delay(Math.min(400, end - Date.now()));
    }
  }
  async context(a: Actor, id: string, run: string) {
    const e = await this.db.getExperiment(a.scope, id);
    lease(e, a.name, a.lease);
    return context(e, await this.db.getDataset(a.scope, e.datasetId), findRun(e, run));
  }
  async evidence(a: Actor, id: string, run: string, body: unknown) {
    const exp = await this.db.getExperiment(a.scope, id);
    lease(exp, a.name, a.lease);
    const d = await this.db.getDataset(a.scope, exp.datasetId);
    return this.db.change(a.scope, id, (e) => {
      lease(e, a.name, a.lease);
      return evidence(e, d, findRun(e, run), body);
    });
  }
  private supervise<T>(a: Actor, id: string, fn: (e: Experiment, author: string) => T) {
    return this.db.change(a.scope, id, (e) =>
      fn(e, a.name + '/' + lease(e, a.name, a.lease).owner),
    );
  }
  respond(a: Actor, id: string, event: string, body: unknown) {
    return this.supervise(a, id, (e, author) => externalResponse(e, event, body, author));
  }
  async results(a: Actor, id: string) {
    const e = await this.db.getExperiment(a.scope, id);
    const { status, results, balance } = e;
    return { status, results, balance, billing: billing(e) };
  }
  revise(a: Actor, id: string, scope: string, body: unknown) {
    return this.db.change(a.scope, id, (e) => {
      if (e.mode === 'internal') {
        if (!a.roles.includes('author')) throw new ForbiddenException();
        return revise(e, scope, body, a.name);
      }
      if (!a.roles.includes('supervisor')) throw new ForbiddenException();
      return revise(e, scope, body, a.name + '/' + lease(e, a.name, a.lease).owner);
    });
  }
}
