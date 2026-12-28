import { generateInput } from './generate-input';
import {
  bindTarget,
  draft,
  effectiveCatalog,
  resolveSchema,
  setSubsets,
  catalogQuery,
  freezeCatalog,
  inspectCatalog,
  parse,
  replayPages,
  type BoundRun,
} from './catalog';
import { setupSchema, initialContextSchema } from './agent-setup';
import {
  archiveSchema,
  goalsSchema,
  membershipSchema,
  projectSchema,
  goalReport,
} from './projects';
import { isDeepStrictEqual } from 'node:util';
import { createHash, randomUUID } from 'node:crypto';
import { Inject, Injectable, ForbiddenException } from '@nestjs/common';
import { Actor, Role } from './access';
import { billing, externalResponse } from './billing';
import { setTimeout as delay } from 'node:timers/promises';
import { Store, launchId, checkPage } from './store';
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
  projects: ['author', 'reader', 'supervisor'],
  project: ['author', 'reader', 'supervisor'],
  createProject: ['author'],
  projectGoals: ['author'],
  archive: ['author'],
  membership: ['author'],
  draft: ['author'],
  queryCatalog: ['author', 'reader', 'supervisor'],
  hostCatalog: ['host'],
  generateInput: ['author', 'supervisor'],
  createDataset: ['author'],
  datasets: ['author', 'reader'],
  dataset: ['author', 'reader'],
  launch: ['author'],
  experiments: ['author', 'reader', 'supervisor', 'host'],
  experiment: ['author', 'reader', 'supervisor'],
  runs: ['author', 'reader', 'supervisor'],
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

  async draft(a: Actor, body: unknown, token: string) {
    assert(string(token), 'Idempotency-Key required');
    const initial = draft(launchId(a.scope, token), body, this.cfg);
    const { id, name, status, catalog, catalogTarget } = await this.db.create(
      'drafts',
      a.scope,
      initial,
    );
    return { id, name, status, catalog, catalogTarget };
  }
  async queryCatalog(a: Actor, id: string, body: unknown) {
    const q = parse(catalogQuery, body);
    const e = await this.db.owner(a.scope, id);
    const needsLease = !a.roles.includes('author') && !a.roles.includes('reader');
    if (needsLease) {
      if (e.status === 'draft' || !q.runId)
        throw new ForbiddenException('Supervisor requires an active run');
      lease(e, a.name, a.lease);
    }
    let bound: BoundRun | undefined;
    if (q.runId) {
      assert(e.status !== 'draft', 'Draft has no runs');
      bound = { e, r: findRun(e, q.runId), d: await this.db.getDataset(a.scope, e.datasetId) };
    }
    return inspectCatalog(effectiveCatalog(e), q, a.scope, this.cfg, bound);
  }
  // The host sends the authorized set before prompt assembly. First capture
  // freezes the parent. Later runs may only narrow it, never expand it.
  async resolveCatalog(a: Actor, id: string, run: string, body: unknown) {
    const { target, snapshot } = parse(resolveSchema, body);
    await this.db.change(a.scope, id, (e) => {
      active(e);
      const r = findRun(e, run);
      bindTarget(e, target);
      if (r.catalogResolved) return;
      conflict(!r.host && !r.turns.length, 'Run already started');
      if (!e.catalog) {
        conflict(
          e.runs.every((other) => !other.turns.length && !other.host),
          'Experiment already started',
        );
        e.catalogSnapshot = freezeCatalog(id, snapshot, this.cfg);
        e.catalog = { id: e.catalogSnapshot.id, mode: 'dynamic' };
      }
      const names = new Set(snapshot.tools.map((t) => t.name));
      const permitted = effectiveCatalog(e, r)
        .tools.map((t) => t.name)
        .filter((n) => names.has(n));
      if (permitted.length !== e.catalogSnapshot!.tools.length) r.toolSubset = permitted;
      r.catalogResolved = true;
    });
    return this.hostCatalog(a, id, run);
  }
  async hostCatalog(a: Actor, id: string, run: string) {
    const e = await this.db.getExperiment(a.scope, id);
    active(e);
    const r = findRun(e, run);
    const c = effectiveCatalog(e, r);
    const d = await this.db.getDataset(a.scope, e.datasetId);
    return {
      id: c.id,
      mode: e.catalog!.mode,
      tools: c.tools,
      initiallyLoaded: c.initiallyLoaded,
      searches: e.catalog!.mode === 'replay' ? replayPages(c, { d, e, r }) : [],
    };
  }
  projects(a: Actor, limit = '20', offset = '0', includeArchived = 'false') {
    return this.db.list('projects', a.scope, +limit, +offset, includeArchived);
  }
  project(a: Actor, id: string) {
    return this.db.getProject(a.scope, id);
  }
  async createProject(a: Actor, body: unknown) {
    return this.db.create('projects', a.scope, {
      ...parse(projectSchema, body),
      id: randomUUID(),
      createdAt: now(),
    });
  }
  async projectGoals(a: Actor, id: string, body: unknown) {
    const goals = parse(goalsSchema, body);
    return this.db.edit('projects', a.scope, id, (project) => {
      project.goals = goals;
      return project;
    });
  }
  private async activeProject(a: Actor, id: string) {
    const project = await this.project(a, id);
    conflict(!project.archivedAt, 'Restore this project before using it');
    return project;
  }
  async membership(a: Actor, body: unknown) {
    const { kind, id, projectId } = parse(membershipSchema, body);
    const project = projectId ? await this.activeProject(a, projectId) : undefined;
    return this.db.edit(kind, a.scope, id, (item) => {
      if ('runs' in item && project?.target) {
        conflict(
          !item.runs.some((run) => run.turns.length && !run.host),
          'Cannot verify the target of an unbound run',
        );
        bindTarget(item, project.target);
        item.requireHostTarget = true;
      }
      if (projectId) item.projectId = projectId;
      else delete item.projectId;
      return { id, projectId };
    });
  }
  async archive(a: Actor, body: unknown) {
    const { kind, id, experimentId, archived } = parse(archiveSchema, body);
    const change = (item: { archivedAt?: string }) => {
      if (archived) item.archivedAt ??= now();
      else delete item.archivedAt;
      return { id, archived, archivedAt: item.archivedAt };
    };
    if (kind === 'runs') {
      assert(experimentId, 'Provide experimentId for a run');
      return this.db.change(a.scope, experimentId, (e) => change(findRun(e, id)));
    }
    assert(experimentId === undefined, 'experimentId is only used for runs');
    return this.db.edit(kind, a.scope, id, change);
  }
  generateInput(body: unknown) {
    return generateInput(this.cfg.supervisor, body);
  }
  async createDataset(a: Actor, body: unknown) {
    const d = dataset(body);
    if (d.parentId) {
      const parent = await this.db.getDataset(a.scope, d.parentId);
      conflict(!parent.archivedAt, 'Restore the parent dataset before revising it');
      conflict(
        !d.projectId || d.projectId === parent.projectId,
        'Cannot change project in a revision',
      );
      conflict(
        !d.origin || isDeepStrictEqual(d.origin, parent.origin),
        'Cannot change dataset origin',
      );
      if (parent.origin) d.origin = parent.origin;
      if (parent.projectId) d.projectId = parent.projectId;
      d.seriesId = parent.seriesId ?? parent.id;
      d.version = (parent.version ?? 1) + 1;
      // One successor per snapshot, even with concurrent writers and without transactions.
      d.id = 'dv-' + launchId(a.scope, d.parentId);
    }
    if (d.projectId) await this.activeProject(a, d.projectId);
    return this.db.create('datasets', a.scope, d);
  }
  datasets(a: Actor, limit = '20', offset = '0', includeArchived = 'false', projectId?: string) {
    return this.db.list('datasets', a.scope, +limit, +offset, includeArchived, projectId);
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
    const id = launchId(a.scope, token);
    const launchHash = createHash('sha256')
      .update(
        JSON.stringify(body, (_key, v) =>
          v && typeof v === 'object' && !Array.isArray(v)
            ? Object.fromEntries(
                Object.keys(v)
                  .sort()
                  .map((k) => [k, v[k]]),
              )
            : v,
        ),
      )
      .digest('hex');
    // A retry must survive a change of folder, default goals or archive state.
    const existing = await this.db.launched(a.scope, id, launchHash);
    if (existing) return view(existing);
    const {
      catalog,
      toolSubsets,
      draftId,
      projectId = d.projectId,
      goals,
      ...plan
    } = body as Record<string, unknown>;
    const e = experiment(plan, d, id);
    assert(projectId === undefined || string(projectId), 'Invalid project');
    conflict(!d.archivedAt, 'Restore the dataset before starting new experiments');
    conflict(!d.projectId || projectId === d.projectId, 'Dataset belongs to another project');
    const project = projectId ? await this.activeProject(a, projectId) : undefined;
    if (project) e.projectId = project.id;
    if (goals !== undefined) e.goals = parse(goalsSchema, goals);
    else if (project?.goals) e.goals = project.goals;
    if (draftId !== undefined || catalog !== undefined) {
      if (draftId !== undefined)
        assert(
          draftId === id && catalog === undefined,
          'Use the same experiment key and omit catalog when launching a draft',
        );
      const source =
        draftId !== undefined
          ? await this.db.owner(a.scope, id)
          : draft(id, { name: e.name, catalog }, this.cfg);
      assert(source.name === e.name && source.catalogSnapshot && source.catalog, 'Invalid draft');
      e.catalogSnapshot = source.catalogSnapshot;
      e.catalog = source.catalog;
      e.catalogTarget = source.catalogTarget;
    }
    if (project?.target) {
      bindTarget(e, project.target);
      e.requireHostTarget = true;
    }
    if (toolSubsets !== undefined) setSubsets(e, toolSubsets);
    e.launchHash = launchHash;
    assert(
      e.mode === 'external' || this.cfg.supervisor?.enabled,
      'Internal supervisor is disabled',
    );
    return view(
      draftId !== undefined
        ? await this.db.activate(a.scope, e)
        : await this.db.create('experiments', a.scope, e),
    );
  }
  experiments(a: Actor, limit = '20', offset = '0', includeArchived = 'false', projectId?: string) {
    return this.db.list('experiments', a.scope, +limit, +offset, includeArchived, projectId);
  }
  async runs(a: Actor, id: string, limit = '20', offset = '0', includeArchived = 'false') {
    checkPage(+limit, +offset, includeArchived);
    const e = await this.db.getExperiment(a.scope, id);
    const visible = e.runs.filter((r) => includeArchived === 'true' || !r.archivedAt);
    const data = visible
      .slice(+offset, +offset + +limit)
      .map(
        ({
          id,
          caseId,
          model,
          reasoningEffort,
          contextVariantId,
          repetition,
          status,
          archivedAt,
        }) => ({
          id,
          caseId,
          model,
          reasoningEffort,
          contextVariantId,
          repetition,
          status,
          archivedAt,
        }),
      );
    return {
      data,
      pagination: {
        total: visible.length,
        offset: +offset,
        limit: +limit,
        hasMore: +offset + data.length < visible.length,
      },
    };
  }
  async experiment(a: Actor, id: string) {
    const e = await this.db.getExperiment(a.scope, id);
    const usage = billing(e);
    return { ...view(e), billing: usage, ...goalReport(e, usage.combined.costUsd) };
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
      supportsEndOnWait: true,
      input: context(e, d, r).input,
      ...(r.contextVariantId
        ? { contextVariant: e.contextVariants?.find((v) => v.id === r.contextVariantId) }
        : {}),
      model: r.model,
      ...(r.reasoningEffort ? { reasoningEffort: r.reasoningEffort } : {}),
      ...(e.catalog ? { catalog: e.catalog } : {}),
    };
  }
  // Bind once, under the same optimistic lock as turn submission. The host
  // supplies a random capability per invocation, never exposed in the trace.
  start(a: Actor, id: string, run: string, body: unknown, key: string) {
    fields(body, 'executionId kind target provider model finalTool setup initialContext');
    const initialContext =
      body.initialContext === undefined
        ? undefined
        : parse(initialContextSchema, body.initialContext, 'initial context');
    const setup = body.setup === undefined ? undefined : parse(setupSchema, body.setup);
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
      if (e.catalog || e.catalogTarget) bindTarget(e, { kind, target });
      if (setup && r.toolSubset && e.catalogSnapshot) {
        const catalogNames = new Set(e.catalogSnapshot.tools.map((tool) => tool.name));
        const allowed = new Set(r.toolSubset);
        conflict(
          setup.fixedTools.every((tool) => !catalogNames.has(tool.name) || allowed.has(tool.name)),
          'Initial tool outside run subset',
        );
      }
      conflict(
        isDeepStrictEqual(
          setup?.contextVariant,
          e.contextVariants?.find((v) => v.id === r.contextVariantId),
        ),
        'Host did not acknowledge the requested context variant',
      );
      if ((r.reasoningEffort || r.contextVariantId) && r.model !== 'original')
        conflict(model === r.model, 'Host did not apply the requested model');
      if (r.reasoningEffort && r.reasoningEffort !== 'inherit') {
        conflict(
          setup?.reasoningEffort === r.reasoningEffort,
          'Host did not apply the requested reasoning effort',
        );
      }
      const setupId = setup && createHash('sha256').update(JSON.stringify(setup)).digest('hex');
      if (setup && setupId) (e.agentSetups ??= {})[setupId] = setup;
      r.host = {
        ...(setupId ? { setupId } : {}),
        ...(initialContext !== undefined ? { initialContext } : {}),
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

  // The host that reserved a legacy run can attest to missing history once.
  // Never replace a start-time declaration, including an explicit empty history.
  recoverInitialContext(a: Actor, id: string, run: string, body: unknown, key: string) {
    fields(body, 'initialContext');
    const history = parse(initialContextSchema, body.initialContext, 'initial context');
    return this.db.change(a.scope, id, (e) => {
      const r = findRun(e, run);
      if (!r.host || !key || createHash('sha256').update(key).digest('hex') !== r.host.keyDigest)
        throw new ForbiddenException('Reserved for another host');
      conflict(
        e.status === 'completed' && r.status === 'completed',
        'Only completed experiments support history recovery',
      );
      if (r.host.initialContext !== undefined) {
        conflict(
          !!r.host.contextRecoveredAt && isDeepStrictEqual(history, r.host.initialContext),
          'Initial context already declared',
        );
      } else {
        r.host.initialContext = history;
        r.host.contextRecoveredAt = now();
      }
      return { contextRecoveredAt: r.host.contextRecoveredAt };
    });
  }

  async submit(a: Actor, id: string, run: string, body: unknown, key?: string) {
    return this.db.change(a.scope, id, (e) => {
      const r = findRun(e, run);
      if (e.requireHostTarget)
        conflict(!!r.host, 'Start with the configured project target before submitting turns');
      if (r.reasoningEffort && r.reasoningEffort !== 'inherit')
        conflict(
          !!r.host?.setupId,
          'Start with the requested reasoning effort before submitting turns',
        );
      if (r.host && (!key || createHash('sha256').update(key).digest('hex') !== r.host.keyDigest))
        throw new ForbiddenException('Reserved for another host');
      if (r.contextVariantId)
        conflict(
          !!r.host?.setupId && !!(body as { contextReport?: unknown })?.contextReport,
          'Start the context variant and report each turn',
        );
      const t = turn(r, body);
      if (t.catalogId) conflict(t.catalogId === e.catalog?.id, 'Different catalog version');
      if (e.catalogSnapshot && r.toolSubset) {
        const allowed = new Set(r.toolSubset);
        const restricted = new Set(
          e.catalogSnapshot.tools.map((x) => x.name).filter((n) => !allowed.has(n)),
        );
        const names = [
          ...(t.visibleTools ?? []),
          ...t.calls.flatMap((x) => x.control?.names ?? []),
        ];
        conflict(!names.some((n) => restricted.has(n)), 'Tool outside run subset');
      }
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
    const usage = billing(e);
    return {
      status,
      results,
      balance,
      contextVariants: e.contextVariants,
      billing: usage,
      goals: e.goals,
      ...goalReport(e, usage.combined.costUsd),
    };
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
