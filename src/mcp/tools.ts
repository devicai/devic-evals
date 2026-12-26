import { generation } from '../generate-input';
import { caseBrief, inputSource, inputPreview } from '../initial-input';
import { draftSchema, catalogQuery, control, catalogPlan, subsetSchema } from '../catalog';
import { projectSchema, goalsSchema, archiveSchema, membershipSchema } from '../projects';
import { variantsSchema, contextReportSchema } from '../context-variants';
import { effort } from '../agent-setup';
import { z } from 'zod/v4';
import type { Tool } from '@modelcontextprotocol/sdk/types.js';
import { Actor } from '../access';
import { Evaluations, permissions } from '../evaluations';

const id = z.string().min(1).max(256);
const json = z.record(z.string(), z.unknown());
const experiment = { experimentId: id };
const run = { ...experiment, runId: id };
const reserved = { ...experiment, leaseId: id };
const page = {
  includeArchived: z.boolean().optional(),
  limit: z.number().int().positive().max(100).optional(),
  offset: z.number().int().nonnegative().optional(),
};
const usage = z.strictObject({
  inputTokens: z.number(),
  cachedTokens: z.number(),
  outputTokens: z.number(),
  costUsd: z.number(),
  latencyMs: z.number(),
});
const call = z.strictObject({ id, tool: id, args: z.unknown(), control: control.optional() });
const reply = z.strictObject({
  id,
  output: z.unknown(),
  source: z
    .enum(['synthetic', 'reference'])
    .optional()
    .describe(
      'Simulated reply origin. Use reference only with cited steps read for this run. Omit for host controls.',
    ),
  evidence: z.array(id).optional(),
  assessment: json.optional(),
});
const decision = z.strictObject({
  verdict: z.enum(['pass', 'fail', 'review']),
  observation: z.string(),
  replies: z.array(reply),
  patch: json.optional(),
  supervisorUsage: usage.optional(),
});
const result = z.strictObject({ value: json, supervisorUsage: usage.optional() });

function tool<T extends z.ZodRawShape>(
  action: keyof typeof permissions,
  name: string,
  description: string,
  write: boolean,
  shape: T,
  handle: (s: Evaluations, a: Actor, input: z.output<z.ZodObject<T>>) => Promise<unknown>,
) {
  const schema = z.strictObject(shape);
  const spec: Tool = {
    name,
    description,
    inputSchema: z.toJSONSchema(schema, { target: 'draft-7' }) as Tool['inputSchema'],
    annotations: {
      readOnlyHint: !write,
      destructiveHint: action === 'cancel',
      openWorldHint: false,
    },
  };
  return {
    action,
    spec,
    write,
    permitted: (a: Actor) => permissions[action].some((role) => a.roles.includes(role)),
    invoke(s: Evaluations, a: Actor, raw: unknown) {
      const input = schema.parse(raw);
      return handle(
        s,
        { ...a, lease: 'leaseId' in input ? String(input.leaseId) : undefined },
        input,
      );
    },
  };
}

export const tools = [
  tool(
    'projects',
    'list_projects',
    'List projects in this workspace. Archived projects are hidden by default.',
    false,
    page,
    (s, a, p) =>
      s.projects(
        a,
        String(p.limit ?? 20),
        String(p.offset ?? 0),
        String(p.includeArchived ?? false),
      ),
  ),
  tool(
    'project',
    'get_project',
    'Read a project, its target and default goals.',
    false,
    { projectId: id },
    (s, a, p) => s.project(a, p.projectId),
  ),
  tool(
    'createProject',
    'create_project',
    'Create a project with an optional agent target and default experiment goals.',
    true,
    projectSchema.shape,
    (s, a, p) => s.createProject(a, p),
  ),
  tool(
    'projectGoals',
    'set_project_goals',
    'Replace project goals for future experiments.',
    true,
    { projectId: id, goals: goalsSchema },
    (s, a, p) => s.projectGoals(a, p.projectId, p.goals),
  ),
  tool(
    'archive',
    'set_archived',
    'Archive or restore a project, dataset, experiment or run. Runs need experimentId. Execution and metrics are unchanged.',
    true,
    archiveSchema.shape,
    (s, a, p) => s.archive(a, p),
  ),
  tool(
    'membership',
    'set_project',
    'Organize a dataset or experiment. Pass a null projectId to ungroup it.',
    true,
    membershipSchema.shape,
    (s, a, p) => s.membership(a, p),
  ),
  tool(
    'draft',
    'draft_experiment',
    'Prepare an experiment with its own catalog before finalizing the dataset. Reuse its ID and idempotency key at launch.',
    true,
    { idempotencyKey: id, ...draftSchema.shape },
    (s, a, { idempotencyKey, ...input }) => s.draft(a, input, idempotencyKey),
  ),
  tool(
    'queryCatalog',
    'query_catalog',
    'Inspect a summary, search, describe selected schemas, or read state and replay searches at a turn. A supervisor must supply a lease and put runId in query.',
    false,
    { experimentId: id, query: catalogQuery, leaseId: id.optional() },
    (s, a, p) => s.queryCatalog(a, p.experimentId, p.query),
  ),
  tool(
    'datasets',
    'list_datasets',
    'List immutable datasets in this workspace.',
    false,
    { ...page, projectId: id.optional() },
    (s, a, p) =>
      s.datasets(
        a,
        String(p.limit ?? 20),
        String(p.offset ?? 0),
        String(p.includeArchived ?? false),
        p.projectId,
      ),
  ),
  tool(
    'dataset',
    'get_dataset',
    'Read a frozen dataset including cases and historical evidence.',
    false,
    { datasetId: id },
    (s, a, p) => s.dataset(a, p.datasetId),
  ),
  tool(
    'generateInput',
    'generate_input',
    'Spend a supervisor inference to draft one synthetic initial user input. Review before freezing. Use only sanitized examples.',
    true,
    generation,
    (s, _a, p) => s.generateInput(p),
  ),
  tool(
    'createDataset',
    'create_dataset',
    'Freeze full case inputs. Set parentId to the latest snapshot ID to save a new immutable version with inherited origin and project. Set inputSource to {kind:reference, referenceId} for verbatim inputs or {kind:synthetic, generator} for supervisor variations. inputPreview is display only. Include the historical system prompt and complete offered tool catalog when recorded.',
    true,
    {
      name: id,
      projectId: id.optional(),
      parentId: id.optional(),
      origin: z
        .strictObject({ system: id, kind: id, id, name: id, projectId: id.optional() })
        .optional(),
      cases: z.array(
        z.strictObject({
          id,
          input: z.unknown(),
          inputSource: inputSource.optional(),
          ...caseBrief,
          inputPreview: inputPreview.optional(),
          plan: z.unknown(),
          referenceIds: z.array(id),
        }),
      ),
      references: z.array(
        z.strictObject({
          id,
          systemPrompt: z.string().optional(),
          availableTools: z
            .array(
              z.strictObject({
                name: id,
                description: z.string().optional(),
                inputSchema: json.optional(),
              }),
            )
            .optional(),
          steps: z.array(
            z.strictObject({
              tool: id,
              args: z.unknown(),
              output: z.unknown(),
              control: control.omit({ output: true }).optional(),
            }),
          ),
        }),
      ),
    },
    (s, a, p) => s.createDataset(a, p),
  ),
  tool(
    'experiments',
    'list_experiments',
    'List experiments and their current status.',
    false,
    { ...page, projectId: id.optional() },
    (s, a, p) =>
      s.experiments(
        a,
        String(p.limit ?? 20),
        String(p.offset ?? 0),
        String(p.includeArchived ?? false),
        p.projectId,
      ),
  ),
  tool(
    'runs',
    'list_runs',
    'List run summaries within an experiment. Archived runs are hidden by default.',
    false,
    { ...experiment, ...page },
    (s, a, p) =>
      s.runs(
        a,
        p.experimentId,
        String(p.limit ?? 20),
        String(p.offset ?? 0),
        String(p.includeArchived ?? false),
      ),
  ),
  tool(
    'experiment',
    'get_experiment',
    'Read the complete run manifest including archived runs, decisions, billing, goals, goalReport and revisions.',
    false,
    experiment,
    (s, a, p) => s.experiment(a, p.experimentId),
  ),
  tool(
    'launch',
    'create_experiment',
    'Plan paired runs. The first model is the baseline. The host executes the manifest. Reuse the idempotency key on retry.',
    true,
    {
      idempotencyKey: id,
      name: id,
      datasetId: id,
      projectId: id.optional(),
      goals: goalsSchema.optional(),
      catalog: catalogPlan.optional(),
      draftId: id.optional(),
      toolSubsets: subsetSchema.optional(),
      models: z.array(id),
      contextVariants: variantsSchema
        .optional()
        .describe(
          'Cross named context variants with each model and effort. Omitted policies inherit host defaults. The first variant is the baseline.',
        ),
      reasoningEfforts: z
        .array(effort)
        .min(1)
        .optional()
        .describe(
          'Cross each model with these levels in order. The first pair is the baseline. Inherit uses the agent configuration.',
        ),
      mode: z.enum(['internal', 'external']),
      repetitions: z.number().int().positive(),
      runSchema: json,
      experimentSchema: json,
      instructions: z.string().optional(),
      criteria: z.array(
        z.strictObject({
          name: id,
          metric: z.enum([
            'passRate',
            'regressions',
            'costUsd',
            'savingsPct',
            'tokens',
            'latencyP95Ms',
            'compactions',
            'offloadTurns',
            'resultRate',
          ]),
          op: z.enum(['>=', '<=', '==', '!=', '>', '<']),
          value: z.number(),
          severity: z.enum(['warn', 'block']).optional(),
          model: id.optional(),
          reasoningEffort: effort.optional(),
          contextVariantId: id.optional(),
          caseId: id.optional(),
          path: id.optional(),
        }),
      ),
    },
    (s, a, { idempotencyKey, ...plan }) => s.launch(a, plan, idempotencyKey),
  ),
  tool(
    'cancel',
    'cancel_experiment',
    'Cancel an active experiment and stop accepting new turns.',
    true,
    experiment,
    (s, a, p) => s.cancel(a, p.experimentId),
  ),
  tool(
    'retry',
    'retry_supervisor',
    'Resume a paused internal supervisor after resolving repeated provider errors.',
    true,
    experiment,
    (s, a, p) => s.retry(a, p.experimentId),
  ),
  tool(
    'input',
    'get_run_input',
    'Host only. Read executor input and selected model.',
    false,
    run,
    (s, a, p) => s.input(a, p.experimentId, p.runId),
  ),
  tool(
    'submit',
    'submit_turn',
    'Host only. Submit each assistant message with a stable ID and sequence starting at 1.',
    true,
    {
      ...run,
      turn: z.strictObject({
        contextReport: contextReportSchema.optional(),
        catalogId: id.optional(),
        visibleTools: z.array(id).optional(),
        id,
        seq: z.number().int(),
        text: z.string(),
        calls: z.array(call),
        final: z.boolean(),
        usage: usage.optional(),
      }),
    },
    (s, a, p) => s.submit(a, p.experimentId, p.runId, p.turn),
  ),
  tool(
    'output',
    'get_turn_output',
    'Host only. Wait for ready before returning simulated tool outputs. Never dispatch real tools.',
    false,
    { ...run, turnId: id },
    (s, a, p) => s.output(a, p.experimentId, p.runId, p.turnId),
  ),
  tool(
    'claim',
    'claim_experiment',
    'Reserve an external experiment. Keep the returned lease ID private and use it for supervisor calls.',
    true,
    { ...experiment, owner: id },
    (s, a, p) => s.claim(a, p.experimentId, { owner: p.owner }),
  ),
  tool(
    'renew',
    'renew_lease',
    'Renew a supervisor reservation before it expires.',
    true,
    reserved,
    (s, a, p) => s.renew(a, p.experimentId),
  ),
  tool('release', 'release_lease', 'Release a supervisor reservation.', true, reserved, (s, a, p) =>
    s.release(a, p.experimentId),
  ),
  tool(
    'next',
    'next_event',
    'Read the pending turn, run grade or experiment grade. Wait up to 25 seconds.',
    false,
    { ...reserved, wait: z.number().int().min(0).max(25).optional() },
    (s, a, p) => s.next(a, p.experimentId, String(p.wait ?? 0)),
  ),
  tool(
    'context',
    'get_run_context',
    'Read the plan, input, run history, state, criteria, schemas and case-scoped referenceContexts with historical instructions and available tools.',
    false,
    { ...reserved, runId: id },
    (s, a, p) => s.context(a, p.experimentId, p.runId),
  ),
  tool(
    'evidence',
    'search_evidence',
    'Search only references allowed for this run. Registers returned step IDs for later citation.',
    true,
    {
      ...reserved,
      runId: id,
      referenceId: id.optional(),
      tool: id.optional(),
      query: id.optional(),
    },
    (s, a, { experimentId, runId, leaseId: _lease, ...filters }) =>
      s.evidence(a, experimentId, runId, filters),
  ),
  tool(
    'respond',
    'respond_to_event',
    'Simulate every call or submit a schema-valid result. Give a brief factual observation. Never execute business tools.',
    true,
    { ...reserved, eventId: id, response: z.union([decision, result]) },
    (s, a, p) => s.respond(a, p.experimentId, p.eventId, p.response),
  ),
  tool(
    'results',
    'get_results',
    'Read versioned grades, comparison checks and billing.',
    false,
    experiment,
    (s, a, p) => s.results(a, p.experimentId),
  ),
  tool(
    'revise',
    'revise_result',
    'Append a correction using the current version. Scope is a run ID or experiment. External experiments require a lease.',
    true,
    {
      ...experiment,
      leaseId: id.optional(),
      scope: id,
      value: json,
      reason: id,
      version: z.number().int().positive(),
    },
    (s, a, p) =>
      s.revise(a, p.experimentId, p.scope, {
        version: p.version,
        value: p.value,
        reason: p.reason,
      }),
  ),
];
export const catalog = tools.map(({ spec, write }) => ({
  name: spec.name,
  description: spec.description!,
  write,
  writeAccess: write,
  parameters: Object.entries(spec.inputSchema.properties ?? {}).map(([name, value]) => {
    const field = value as { type?: string; description?: string };
    return {
      name,
      type: field.type ?? 'json',
      required: spec.inputSchema.required?.includes(name) ?? false,
      description: field.description ?? name,
    };
  }),
  inputSchema: spec.inputSchema,
}));
