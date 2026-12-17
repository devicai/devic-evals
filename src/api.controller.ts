import { billing, externalResponse } from './billing';
import {
  Body,
  Controller,
  Get,
  Post,
  Put,
  Headers,
  Param,
  Query,
  Inject,
  HttpCode,
  ForbiddenException,
} from '@nestjs/common';
import { ApiSecurity, ApiTags } from '@nestjs/swagger';
import { setTimeout as delay } from 'node:timers/promises';
import { Access, Actor, Caller } from './access';
import { Store, launchId } from './store';
import { CONFIG } from './config/config.loader';
import { ModuleConfig } from './config/config.types';
import { assert, fields, string, dataset, experiment, Experiment, turn } from './domain';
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

@ApiSecurity('apiKey')
@ApiTags('Evaluations')
@Controller()
export class ApiController {
  constructor(
    private db: Store,
    @Inject(CONFIG) private cfg: ModuleConfig,
  ) {}
  private get ttl() {
    return (this.cfg.leaseSeconds ?? 120) * 1000;
  }

  @Access('author')
  @Post('datasets')
  createDataset(@Caller() a: Actor, @Body() body: unknown) {
    return this.db.create('datasets', a.scope, dataset(body));
  }
  @Access('author', 'reader')
  @Get('datasets')
  datasets(@Caller() a: Actor, @Query('limit') limit = '20', @Query('offset') offset = '0') {
    return this.db.list('datasets', a.scope, +limit, +offset);
  }
  @Access('author', 'reader')
  @Get('datasets/:id')
  dataset(@Caller() a: Actor, @Param('id') id: string) {
    return this.db.getDataset(a.scope, id);
  }

  @Access('author')
  @Post('experiments')
  async launch(
    @Caller() a: Actor,
    @Body() body: unknown,
    @Headers('idempotency-key') token: string,
  ) {
    assert(string(token), 'Idempotency-Key required');
    assert(
      typeof body === 'object' && body && 'datasetId' in body && string(body.datasetId),
      'Missing datasetId',
    );
    const d = await this.db.getDataset(a.scope, body.datasetId);
    const e = experiment(body, d, launchId(a.scope, token));
    assert(
      e.mode === 'external' || this.cfg.supervisor?.enabled,
      'Internal supervisor is disabled',
    );
    return view(await this.db.create('experiments', a.scope, e));
  }
  @Access('author', 'reader', 'supervisor', 'host')
  @Get('experiments')
  experiments(@Caller() a: Actor, @Query('limit') limit = '20', @Query('offset') offset = '0') {
    return this.db.list('experiments', a.scope, +limit, +offset);
  }
  @Access('author', 'reader', 'supervisor')
  @Get('experiments/:id')
  async experiment(@Caller() a: Actor, @Param('id') id: string) {
    const e = await this.db.getExperiment(a.scope, id);
    return { ...view(e), billing: billing(e) };
  }
  @Access('author')
  @Post('experiments/:id/cancel')
  @HttpCode(200)
  cancel(@Caller() a: Actor, @Param('id') id: string) {
    return this.db.change(a.scope, id, (e) => {
      cancel(e);
      return { status: e.status };
    });
  }
  @Access('author')
  @Post('experiments/:id/retry')
  @HttpCode(200)
  retry(@Caller() a: Actor, @Param('id') id: string) {
    return this.db.change(a.scope, id, (e) => {
      assert(e.mode === 'internal' && e.failures >= 3 && pending(e), 'No failed worker to resume');
      e.failures = 0;
      delete e.retryAfter;
      delete e.internalError;
      return { status: e.status };
    });
  }
  @Access('host')
  @Get('experiments/:id/runs/:run/input')
  async input(@Caller() a: Actor, @Param('id') id: string, @Param('run') run: string) {
    const e = await this.db.getExperiment(a.scope, id);
    active(e);
    const r = findRun(e, run);
    const d = await this.db.getDataset(a.scope, e.datasetId);
    return { input: context(e, d, r).input, model: r.model };
  }
  @Access('host')
  @Post('experiments/:id/runs/:run/turns')
  submit(
    @Caller() a: Actor,
    @Param('id') id: string,
    @Param('run') run: string,
    @Body() body: unknown,
  ) {
    return this.db.change(a.scope, id, (e) => {
      const r = findRun(e, run);
      const t = turn(r, body);
      return { id: t.id, seq: t.seq };
    });
  }
  @Access('host')
  @Get('experiments/:id/runs/:run/turns/:turnId/output')
  async output(
    @Caller() a: Actor,
    @Param('id') id: string,
    @Param('run') run: string,
    @Param('turnId') turnId: string,
  ) {
    const e = await this.db.getExperiment(a.scope, id);
    return output(findRun(e, run), turnId);
  }

  @Access('supervisor')
  @Post('experiments/:id/leases')
  claim(@Caller() a: Actor, @Param('id') id: string, @Body() body: unknown) {
    fields(body, 'owner');
    assert(string(body.owner), 'Owner required');
    return this.db.change(a.scope, id, (e) => claim(e, a.name, String(body.owner), this.ttl));
  }
  @Access('supervisor')
  @Post('experiments/:id/leases/renew')
  @HttpCode(200)
  renew(@Caller() a: Actor, @Param('id') id: string) {
    return this.db.change(a.scope, id, (e) => {
      const l = lease(e, a.name, a.lease);
      l.expiresAt = new Date(Date.now() + this.ttl).toISOString();
      return { leaseId: l.leaseId, expiresAt: l.expiresAt };
    });
  }
  @Access('supervisor')
  @Post('experiments/:id/leases/release')
  @HttpCode(200)
  release(@Caller() a: Actor, @Param('id') id: string) {
    return this.db.change(a.scope, id, (e) => {
      lease(e, a.name, a.lease);
      delete e.lease;
      return { released: true };
    });
  }

  @Access('supervisor')
  @Get('experiments/:id/events/next')
  async next(@Caller() a: Actor, @Param('id') id: string, @Query('wait') wait = '0') {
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
  @Access('supervisor')
  @Get('experiments/:id/runs/:run/context')
  async context(@Caller() a: Actor, @Param('id') id: string, @Param('run') run: string) {
    const e = await this.db.getExperiment(a.scope, id);
    lease(e, a.name, a.lease);
    return context(e, await this.db.getDataset(a.scope, e.datasetId), findRun(e, run));
  }
  @Access('supervisor')
  @Post('experiments/:id/runs/:run/evidence')
  @HttpCode(200)
  async evidence(
    @Caller() a: Actor,
    @Param('id') id: string,
    @Param('run') run: string,
    @Body() body: unknown,
  ) {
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
  @Access('supervisor')
  @Post('experiments/:id/events/:event/responses')
  @HttpCode(200)
  respond(
    @Caller() a: Actor,
    @Param('id') id: string,
    @Param('event') event: string,
    @Body() body: unknown,
  ) {
    return this.supervise(a, id, (e, author) => externalResponse(e, event, body, author));
  }
  @Access('supervisor', 'author', 'reader')
  @Get('experiments/:id/results')
  async results(@Caller() a: Actor, @Param('id') id: string) {
    const e = await this.db.getExperiment(a.scope, id);
    const { status, results, balance } = e;
    return { status, results, balance, billing: billing(e) };
  }
  @Access('author', 'supervisor')
  @Put('experiments/:id/results/:scope')
  revise(
    @Caller() a: Actor,
    @Param('id') id: string,
    @Param('scope') scope: string,
    @Body() body: unknown,
  ) {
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
