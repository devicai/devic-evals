import type { SchemaObject } from '@nestjs/swagger/dist/interfaces/open-api-spec.interface';
import { Input, LeaseHeader } from './openapi';
import { ApiHeader, ApiBody } from '@nestjs/swagger';
import {
  Body,
  Controller,
  Get,
  Post,
  Put,
  Headers,
  Param,
  Query,
  HttpCode,
  Inject,
} from '@nestjs/common';
import { ApiSecurity, ApiTags } from '@nestjs/swagger';
import { Access, Actor, Caller } from './access';
import { Evaluations, permissions } from './evaluations';
import { CONFIG } from './config/config.loader';
import { ModuleConfig } from './config/config.types';
const origin = { type: 'string', enum: ['synthetic', 'recorded', 'unknown'] };
const initialContext: SchemaObject = {
  type: 'array',
  description:
    'Ordered history supplied after case input and before turn 1. Empty means none. Omitted means unknown.',
  items: {
    oneOf: [
      {
        type: 'object',
        additionalProperties: false,
        required: ['source', 'role', 'text'],
        properties: {
          source: origin,
          role: { type: 'string', enum: ['user', 'assistant', 'developer', 'system'] },
          text: { type: 'string' },
        },
      },
      {
        type: 'object',
        additionalProperties: false,
        required: ['source', 'role', 'tool', 'args', 'output'],
        properties: {
          source: origin,
          role: { type: 'string', enum: ['tool'] },
          tool: { type: 'string' },
          args: {},
          output: {},
        },
      },
    ],
  },
};

@ApiSecurity('apiKey')
@ApiTags('Evaluations')
@Controller()
export class ApiController {
  constructor(
    private evaluations: Evaluations,
    @Inject(CONFIG) private cfg: ModuleConfig,
  ) {}
  @Access('author', 'reader', 'supervisor', 'host')
  @Get('session')
  session(@Caller() a: Actor) {
    return {
      roles: a.roles,
      scope: a.scope,
      mcpEnabled: this.cfg.mcp?.enabled === true,
      authenticated: this.cfg.auth.enabled,
      internalEnabled: !!this.cfg.supervisor?.enabled,
    };
  }
  @Access(...permissions.draft)
  @Input('draft')
  @Post('experiments/drafts')
  @ApiHeader({ name: 'Idempotency-Key', required: true })
  draft(@Caller() a: Actor, @Body() body: unknown, @Headers('idempotency-key') token: string) {
    return this.evaluations.draft(a, body, token);
  }
  @Access(...permissions.queryCatalog)
  @LeaseHeader(false)
  @Input('queryCatalog', 'query')
  @HttpCode(200)
  @Post('experiments/:id/catalog/query')
  queryCatalog(@Caller() a: Actor, @Param('id') id: string, @Body() body: unknown) {
    return this.evaluations.queryCatalog(a, id, body);
  }
  @Access(...permissions.hostCatalog)
  @Post('experiments/:id/runs/:run/catalog/resolve')
  resolveCatalog(
    @Caller() a: Actor,
    @Param('id') id: string,
    @Param('run') run: string,
    @Body() body: unknown,
  ) {
    return this.evaluations.resolveCatalog(a, id, run, body);
  }
  @Access(...permissions.hostCatalog)
  @Get('experiments/:id/runs/:run/catalog')
  hostCatalog(@Caller() a: Actor, @Param('id') id: string, @Param('run') run: string) {
    return this.evaluations.hostCatalog(a, id, run);
  }

  @Access(...permissions.projects)
  @Get('projects')
  projects(
    @Caller() a: Actor,
    @Query('limit') limit = '20',
    @Query('offset') offset = '0',
    @Query('includeArchived') includeArchived = 'false',
  ) {
    return this.evaluations.projects(a, limit, offset, includeArchived);
  }
  @Access(...permissions.project)
  @Get('projects/:id')
  project(@Caller() a: Actor, @Param('id') id: string) {
    return this.evaluations.project(a, id);
  }
  @Access(...permissions.createProject)
  @Input('createProject')
  @Post('projects')
  createProject(@Caller() a: Actor, @Body() body: unknown) {
    return this.evaluations.createProject(a, body);
  }
  @Access(...permissions.projectGoals)
  @Input('projectGoals', 'goals')
  @Put('projects/:id/goals')
  projectGoals(@Caller() a: Actor, @Param('id') id: string, @Body() body: unknown) {
    return this.evaluations.projectGoals(a, id, body);
  }
  @Access(...permissions.archive)
  @Input('archive')
  @HttpCode(200)
  @Post('archive')
  archive(@Caller() a: Actor, @Body() body: unknown) {
    return this.evaluations.archive(a, body);
  }
  @Access(...permissions.membership)
  @Input('membership')
  @HttpCode(200)
  @Post('membership')
  membership(@Caller() a: Actor, @Body() body: unknown) {
    return this.evaluations.membership(a, body);
  }
  @Access(...permissions.generateInput)
  @Input('generateInput')
  @Post('inputs/generate')
  @HttpCode(200)
  generateInput(@Body() body: unknown) {
    return this.evaluations.generateInput(body);
  }
  @Access(...permissions.createDataset)
  @Input('createDataset')
  @Post('datasets')
  createDataset(@Caller() a: Actor, @Body() body: unknown) {
    return this.evaluations.createDataset(a, body);
  }
  @Access(...permissions.datasets)
  @Get('datasets')
  datasets(
    @Caller() a: Actor,
    @Query('limit') limit = '20',
    @Query('offset') offset = '0',
    @Query('includeArchived') includeArchived = 'false',
    @Query('projectId') projectId?: string,
  ) {
    return this.evaluations.datasets(a, limit, offset, includeArchived, projectId);
  }
  @Access(...permissions.dataset)
  @Get('datasets/:id')
  dataset(@Caller() a: Actor, @Param('id') id: string) {
    return this.evaluations.dataset(a, id);
  }
  @Access(...permissions.launch)
  @Input('launch')
  @ApiHeader({ name: 'Idempotency-Key', required: true })
  @Post('experiments')
  launch(@Caller() a: Actor, @Body() body: unknown, @Headers('idempotency-key') token: string) {
    return this.evaluations.launch(a, body, token);
  }
  @Access(...permissions.experiments)
  @Get('experiments')
  experiments(
    @Caller() a: Actor,
    @Query('limit') limit = '20',
    @Query('offset') offset = '0',
    @Query('includeArchived') includeArchived = 'false',
    @Query('projectId') projectId?: string,
  ) {
    return this.evaluations.experiments(a, limit, offset, includeArchived, projectId);
  }
  @Access(...permissions.runs)
  @Get('experiments/:id/runs')
  runs(
    @Caller() a: Actor,
    @Param('id') id: string,
    @Query('limit') limit = '20',
    @Query('offset') offset = '0',
    @Query('includeArchived') includeArchived = 'false',
  ) {
    return this.evaluations.runs(a, id, limit, offset, includeArchived);
  }
  @Access(...permissions.experiment)
  @Get('experiments/:id')
  experiment(@Caller() a: Actor, @Param('id') id: string) {
    return this.evaluations.experiment(a, id);
  }
  @Access(...permissions.cancel)
  @Post('experiments/:id/cancel')
  @HttpCode(200)
  cancel(@Caller() a: Actor, @Param('id') id: string) {
    return this.evaluations.cancel(a, id);
  }
  @Access(...permissions.retry)
  @Post('experiments/:id/retry')
  @HttpCode(200)
  retry(@Caller() a: Actor, @Param('id') id: string) {
    return this.evaluations.retry(a, id);
  }
  @Access(...permissions.input)
  @Get('experiments/:id/runs/:run/input')
  input(@Caller() a: Actor, @Param('id') id: string, @Param('run') run: string) {
    return this.evaluations.input(a, id, run);
  }
  @Access(...permissions.submit)
  @Post('experiments/:id/runs/:run/start')
  @ApiHeader({ name: 'x-evals-host', required: true })
  @ApiBody({
    schema: {
      type: 'object',
      required: ['executionId', 'kind', 'target', 'provider', 'model'],
      properties: {
        executionId: { type: 'string' },
        kind: { type: 'string' },
        target: { type: 'string' },
        provider: { type: 'string' },
        model: { type: 'string' },
        finalTool: { type: 'string' },
        initialContext,
        setup: {
          type: 'object',
          required: ['systemPrompt', 'fixedTools', 'reasoningEffort'],
          properties: {
            contextVariant: {
              type: 'object',
              description: 'Echo the complete contextVariant from run input after applying it.',
            },
            baseModel: { type: 'string' },
            baseReasoningEffort: { type: 'string', nullable: true },
            reasoningEffort: { type: 'string', nullable: true },
            systemPrompt: { type: 'string' },
            fixedTools: {
              type: 'array',
              items: {
                type: 'object',
                required: ['name'],
                properties: {
                  name: { type: 'string' },
                  description: { type: 'string' },
                  inputSchema: { type: 'object' },
                },
              },
            },
          },
        },
      },
    },
  })
  start(
    @Caller() a: Actor,
    @Param('id') id: string,
    @Param('run') run: string,
    @Body() body: unknown,
    @Headers('x-evals-host') key: string,
  ) {
    return this.evaluations.start(a, id, run, body, key);
  }
  @Access(...permissions.submit)
  @Post('experiments/:id/runs/:run/initial-context')
  @ApiHeader({ name: 'x-evals-host', required: true })
  @ApiBody({
    schema: { type: 'object', required: ['initialContext'], properties: { initialContext } },
  })
  recoverInitialContext(
    @Caller() a: Actor,
    @Param('id') id: string,
    @Param('run') run: string,
    @Body() body: unknown,
    @Headers('x-evals-host') key: string,
  ) {
    return this.evaluations.recoverInitialContext(a, id, run, body, key);
  }
  @Access(...permissions.submit)
  @ApiHeader({ name: 'x-evals-host', required: false })
  @Input('submit', 'turn')
  @Post('experiments/:id/runs/:run/turns')
  submit(
    @Caller() a: Actor,
    @Param('id') id: string,
    @Param('run') run: string,
    @Body() body: unknown,
    @Headers('x-evals-host') key?: string,
  ) {
    return this.evaluations.submit(a, id, run, body, key);
  }
  @Access(...permissions.output)
  @Get('experiments/:id/runs/:run/turns/:turnId/output')
  output(
    @Caller() a: Actor,
    @Param('id') id: string,
    @Param('run') run: string,
    @Param('turnId') turnId: string,
  ) {
    return this.evaluations.output(a, id, run, turnId);
  }
  @Access(...permissions.claim)
  @Input('claim')
  @Post('experiments/:id/leases')
  claim(@Caller() a: Actor, @Param('id') id: string, @Body() body: unknown) {
    return this.evaluations.claim(a, id, body);
  }
  @Access(...permissions.renew)
  @LeaseHeader()
  @Post('experiments/:id/leases/renew')
  @HttpCode(200)
  renew(@Caller() a: Actor, @Param('id') id: string) {
    return this.evaluations.renew(a, id);
  }
  @Access(...permissions.release)
  @LeaseHeader()
  @Post('experiments/:id/leases/release')
  @HttpCode(200)
  release(@Caller() a: Actor, @Param('id') id: string) {
    return this.evaluations.release(a, id);
  }
  @Access(...permissions.next)
  @LeaseHeader()
  @Get('experiments/:id/events/next')
  next(@Caller() a: Actor, @Param('id') id: string, @Query('wait') wait = '0') {
    return this.evaluations.next(a, id, wait);
  }
  @Access(...permissions.context)
  @LeaseHeader()
  @Get('experiments/:id/runs/:run/context')
  context(@Caller() a: Actor, @Param('id') id: string, @Param('run') run: string) {
    return this.evaluations.context(a, id, run);
  }
  @Access(...permissions.evidence)
  @Input('evidence')
  @LeaseHeader()
  @Post('experiments/:id/runs/:run/evidence')
  @HttpCode(200)
  evidence(
    @Caller() a: Actor,
    @Param('id') id: string,
    @Param('run') run: string,
    @Body() body: unknown,
  ) {
    return this.evaluations.evidence(a, id, run, body);
  }
  @Access(...permissions.respond)
  @Input('respond', 'response')
  @LeaseHeader()
  @Post('experiments/:id/events/:event/responses')
  @HttpCode(200)
  respond(
    @Caller() a: Actor,
    @Param('id') id: string,
    @Param('event') event: string,
    @Body() body: unknown,
  ) {
    return this.evaluations.respond(a, id, event, body);
  }
  @Access(...permissions.results)
  @Get('experiments/:id/results')
  results(@Caller() a: Actor, @Param('id') id: string) {
    return this.evaluations.results(a, id);
  }
  @Access(...permissions.revise)
  @Input('revise')
  @LeaseHeader(false)
  @Put('experiments/:id/results/:scope')
  revise(
    @Caller() a: Actor,
    @Param('id') id: string,
    @Param('scope') scope: string,
    @Body() body: unknown,
  ) {
    return this.evaluations.revise(a, id, scope, body);
  }
}
