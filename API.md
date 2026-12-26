# Evaluation protocol v1

The service lives under `/api/v1`. All payloads use JSON. Set `x-api-key` when authentication is enabled. Trusted adapters supply any configured extension headers such as `x-client-uid`. Identifiers are opaque strings. Errors use HTTP status and `message`. Lists return `{data,pagination:{total,offset,limit,hasMore}}`.

## Initial user messages

Freeze the exact JSON value or original text in each case's `input`. The host's `GET /experiments/:id/runs/:runId/input` returns the full value in `input`. Send only that value as the user message. The supervisor context and the dataset expose two optional fields.

- `inputSource` declares authorship. Use `{"kind":"reference","referenceId":"r1"}` for the unchanged user message from an authorized run. Its ID must occur in this case's `referenceIds`. A single reference cannot identify two different initial inputs. The optional `sha256` is the lowercase hash of the UTF-8 bytes of the string, or of JavaScript `JSON.stringify(input)` for structured data. The service checks a supplied digest at freeze time. The importer is responsible for the original trace and its attribution.
- For a new, paraphrased or varied message use `{"kind":"synthetic","generator":"Claude Code"}`. The generator name is optional. Historical examples may still inform simulated replies through `referenceIds`. Omit `inputSource` when authorship is unknown. Historical evidence alone never establishes who wrote a message.
- `inputPreview` is a display-only excerpt of 1–32,000 characters. For long inputs without an excerpt the UI displays the first 2,000 characters by default. Anyone with dataset access can read the entire value. Remove secrets before import. Dataset and MCP requests allow 12 MiB. Leave space for metadata within the 12 MiB snapshot limit.

An external supervisor can write both fields directly during planning. To ask the configured internal supervisor, call `POST /inputs/generate` as author or supervisor with `{"instructions":"Ask for an exchange without an order number","examples":["Can I change my order?"]}`. Instructions are required (1–8,000 characters). Supply at most 12 optional, sanitized examples. Each request sends the supplied content to the configured model and can incur a charge. A successful response contains `input` (text or an object), `inputSource`, and available planning usage and cost. Disabled supervision returns 503. Invalid model output returns 502. Review the draft, copy only input and source into a case and have an author freeze the dataset. This step does not modify any existing case or experiment. The same stored message applies across models, variants and repetitions.

```json
{
  "name": "Order questions",
  "references": [{"id":"r1","steps":[]}],
  "cases": [
    {"id":"original","input":"Track order A1","inputSource":{"kind":"reference","referenceId":"r1"},"referenceIds":["r1"],"plan":{"goal":"Check status"}},
    {"id":"missing-id","input":"Where is my order?","inputSource":{"kind":"synthetic","generator":"Claude Code"},"referenceIds":["r1"],"plan":{"goal":"Ask for the order number"}}
  ]
}
```

## Projects, goals and archiving

Projects are optional, tenant-scoped groups of datasets and experiments. An author can create one with `POST /projects`. The host supplies the external identity at run start. A project can omit `target` for shared evaluations.

```json
{
  "name": "Contact search",
  "target": { "kind": "agent", "target": "contacts-demo" },
  "goals": {
    "maxTotalCostUsd": 0.02,
    "minPassRate": 95,
    "maxMeanMessageLatencyMs": 2000,
    "maxMeanRunDurationMs": 5000,
    "maxMeanTokensPerRun": 2200
  }
}
```

- `GET /projects` and `GET /projects/:id` read projects. `PUT /projects/:id/goals` replaces defaults using the goals object alone. All limits are optional, finite and nonnegative. The percentage is between 0 and 100 inclusive.
- Optionally set `projectId` on dataset creation or launch. A grouped dataset supplies its project and rejects conflicting launches. A project target requires a matching host reservation via `/start` before turns. Launch copies the project goals. A supplied `goals` replaces the entire set, including `{}` to opt out. Editing defaults or moving an experiment preserves its original goals and any bound target.
- `POST /membership` accepts `{"kind":"datasets","id":"d","projectId":"p"}`. Use `experiments` to file an experiment or a null projectId to ungroup. Each operation moves just one entity. The cases, references and existing experiment histories remain intact. A targeted project checks existing hosts and rejects unverifiable past executions.
- `POST /archive` accepts `{"kind":"runs","id":"r","experimentId":"e","archived":true}`. For `projects`, `datasets` or `experiments` omit experimentId. Set archived to false to restore. Only authors can change visibility. Archive preserves execution, evidence, billing and historical metrics. Restore archived datasets and projects before new launches.
- Lists of projects, datasets, experiments and `GET /experiments/:id/runs` hide archived entries by default. Use `?includeArchived=true` to include them. Dataset and experiment lists also support `?projectId=p` and hide children of archived projects. Filters apply before pagination. Direct detail reads preserve the full manifest, with `archivedAt` on individually archived items.

### Reading goals

Read `goalReport` on the experiment or its results. It contains `status` and `checks[]` with `metric`, `op`, `target`, `actual` and `passed`. The report is omitted without goals. It is pending until completion or while a revised aggregate needs review. Cancellation yields cancelled. A failed check gives missed, otherwise missing data gives unknown and all passing gives met. Unevaluated checks have null actual and passed. Goals are advisory. Execution and the separate model comparison criteria are unchanged.

| Goal | Measurement over all runs and configurations |
| --- | --- |
| maxTotalCostUsd | Combined executor and supervisor USD including grading and cache pricing. Any missing charge leaves it unknown. |
| minPassRate | Percentage of runs where every turn passed. A review counts against this rate. |
| maxMeanMessageLatencyMs | Mean of all intervals between consecutive assistant turns within a run, measured at server receipt. Includes tool simulation and supervisor waits. Single-turn runs add no intervals. An empty set yields unknown. |
| maxMeanRunDurationMs | Mean elapsed time from host start to last assistant turn, excluding final grading. Missing host starts yield unknown. |
| maxMeanTokensPerRun | Mean executor input plus output tokens across each run, cached input counted once. Missing turns' usage yields unknown. |

## Datasets and experiments

- POST /datasets freezes `{name, cases:[{id,input,inputSource?,inputPreview?,title?,expectations?,plan,referenceIds:string[]}],references:[{id,systemPrompt?,availableTools?,steps:[{tool,args,output}]}]}`. GET /datasets and GET /datasets/:id retrieve immutable versions. Use only authorized evidence. Cases may use arbitrary JSON for input and plan.
- POST /experiments with header `Idempotency-Key` creates an experiment from `{name,datasetId,mode:"external"|"internal",models:string[],reasoningEfforts?:string[],contextVariants?:ContextVariant[],repetitions:number,runSchema,experimentSchema,criteria:[],instructions?:string}`. The two schemas are JSON Schema objects. Models are ordered, baseline first. The host owns execution and selects a run from the returned manifest.
- GET /experiments?limit=20&offset=0 lists summaries `{id,name,mode,status,createdAt,models,datasetId}`. GET /experiments/:id returns the summary plus `{runs,runSchema,experimentSchema,criteria,instructions,results,balance}`. The rest of the paths below are relative to /experiments/:id.
- Each run has `{id,caseId,model,repetition,status,turns,state}`. Status is ready, waiting, grading, completed or cancelled. A turn is `{id,seq,text,calls:[{id,tool,args}],final,usage?,decision?}`. A decision has `{verdict,observation,replies:[{id,output,evidence?:string[],assessment?:object}],patch?:object}`. Verdict is pass, fail or review. Usage is `{inputTokens,cachedTokens,outputTokens,costUsd,latencyMs}`. Results are append-only `{scope,version,value,author,createdAt,reason}`. Scope is run ID or experiment. Experiment status is running, grading, completed, review_required or cancelled.
- POST /cancel stops further work.

## Tool catalogs

Each experiment owns one frozen Smart Tools catalog. The catalog belongs to the
target agent or assistant. Dataset references describe historical conditions
independently. They never select the target's catalog. Existing experiments
with a stored catalog ID can still read their original snapshot through
their experiment. The former standalone catalog endpoints have been removed.

### Plan before launch

Authors can create a draft with `POST /experiments/drafts` and an
`Idempotency-Key`. This reserves the experiment ID without creating runs.
The response includes the experiment ID, name, status and catalog identity.
Use the draft ID as the experiment ID when searching. For example, submit
the following draft using an authorized export with credentials removed.

```json
{
  "name": "Directory discovery",
  "catalog": {
    "name": "Directory",
    "version": "v1",
    "target": {"kind":"agent","target":"directory-agent"},
    "mode": "replay",
    "initiallyLoaded": [],
    "tools": [
      {"name":"find_contact","group":"Directory","description":"Find by email",
       "inputSchema":{"type":"object","required":["email"]}},
      {"name":"list_contacts","group":"Directory"}
    ]
  }
}
```

Launch via `POST /experiments` with the usual plan, the same key and name
and `draftId` equal to the returned experiment ID. The draft is promoted
atomically. For one-step creation put the same `catalog` object directly
in the launch plan and omit `draftId`. A catalog ID alone is invalid.
An optional `target` pins the host identity. Otherwise the first native
binding sets it. A later host with a different kind or target is rejected.

### Select the tools for each run

Add `toolSubsets` to the launch plan when supplying a catalog or draft.
This example gives the second repetition one tool and the third none.

```json
[
  {"caseId":"lookup","repetition":2,"tools":["find_contact"]},
  {"caseId":"lookup","repetition":3,"tools":[]}
]
```

Each rule requires a case ID. Optional `model` and one-based `repetition`
narrow the match. Unmatched runs inherit the full catalog. Duplicate names,
unknown tools, rules matching no run and overlapping rules are rejected.
Initial tools are intersected with this set. A subset limits eligibility
even after a load. An empty subset still allows the host's built-in controls.
The experiment view reports each run's `toolCount` without carrying the index.

### Private lookups

Use `POST /experiments/:id/catalog/query` with an author or reader key to
plan or review. Add `runId` to any query for the effective subset. A
supervisor-only key needs both `runId` and a live `x-evals-lease`.
The internal evaluator always queries the current run. All operations
leave the executor and the evidence read list unchanged.

| Body fields | Result |
|---|---|
| `{"op":"summary"}` | Snapshot metadata, initial tools and count |
| `{"op":"search","query":"email","page":1,"limit":5}` | Ranked names, groups and short descriptions. Limit 1–25, default 10 |
| `{"op":"describe","names":["find_contact"]}` | Definitions for 1–10 exact names |
| `{"op":"state","runId":"…","turn":3}` | Loaded and discovered names immediately before turn 3 |
| `{"op":"replay","runId":"…","turn":1}` | Observed search arguments, names, source and output at turn 1 |

With `state` or `replay`, add `referenceId` to inspect a one-based step in
a reference assigned to the case. Reference steps retain historical evidence
even if the current run has different grants. Record the original arguments,
output and optional `control: {kind:"search"|"load"|"remove",names:string[],source:"recorded"|"native"|"recomputed"}`.
Historical state starts from recorded available tools. When these are missing,
`initialToolsKnown:false` means only subsequent loads are known. State inferred
from controls depends on capture completeness. A historical
page cannot establish the capabilities of a new run.

### Host resolution

Before assembling the first model request, an authorized Smart Tools host
can call `POST /experiments/:id/runs/:runId/catalog/resolve` with
`{target:{kind,target},snapshot:{name,version,provider?,initiallyLoaded,tools}}`.
When launch omitted the catalog, the first host capture freezes it. The
first capture must cover all tools needed across the experiment. Later
resolutions can only narrow the eligible tools to current host permissions.
Preconfigure the full snapshot if the initial run already has reduced grants.
The host can also read the effective snapshot at
`GET /experiments/:id/runs/:runId/catalog`. Hosts must recheck current
authorization before every injection.

Replay returns eligible recorded pages from `case.plan.replayReferenceId`
or the sole assigned reference. The host checks query and pagination.
Label fresh fallback pages `recomputed`. Dynamic runs use host discovery.
Send `catalogId` and `visibleTools` on turns and include `control.output`
on host-resolved calls. Supervisors grade these with `output:null` and
simulate business replies. The service preserves host control outputs.
The internal evaluator can request `{"catalogQuery":{"id":"…","op":"search","query":"email"}}`.
It shares six lookups per event with evidence reads.

### Optional ranking provider

Default `local` ranks words in names, groups and descriptions. Set a snapshot's
`provider` to an administrator-defined alias for alternative ranking.

```yaml
catalogProviders:
  directory:
    endpoint: https://rank.example.invalid/tools
    apiKey: ${CATALOG_RANK_KEY}
    auth: api-key
```

Use a trusted HTTPS endpoint (loopback HTTP for development). It receives
`POST` with `x-api-key` by default or `Authorization: Bearer` for `auth: bearer`, plus `{scope,catalogId,query,tools:[{name,group?,description?}]}`.
The compact index includes descriptions up to 600 characters. It excludes
schemas and history. The provider returns `{names:string[]}` or `{data:{names:string[]}}`.
Unknown names, redirects and failed requests fail the lookup. A provider may
bill for ranking. Its results are fresh searches and cannot prove past visibility.

## Portable run adapters

The [local CLI](cli/README.md#local-run-adapters) converts historical
LangChain messages and OpenTraces records to a dataset request. Use a
JSON Pointer map for other sources. For live runs, `adapt turn` produces
a turn request and `adapt replies` converts ready output to native tool
messages. `adapt transcript` accepts a leased run context. These offline
transforms require no additional endpoints or permissions. The host
remains responsible for [context management](#host-reporting).

## Host API

- GET /runs/:runId/input returns the initial input, model, optional catalog selection and `supportsEndOnWait:true` when available. The host keeps its original prompt and tools.
- POST /runs/:runId/turns appends one turn with a stable id, integer seq starting at 1, text, calls, final and optional usage. Include every assistant message. A terminal turn has no calls.
- GET /runs/:runId/turns/:turnId/output returns `{ready:false}` or `{ready:true,replies:[{id,output}]}`. Wait until ready, never fall back to real tools. Only deliver replies to the executor.
- A host that understands `supportsEndOnWait:true` may send `canEndOnWait:true` on a non-final turn containing a simulated call, only on the last fragment of an inference. Omit it otherwise. When a simulated tool suspends the agent and no resumption is in scope, the supervisor may set `endOnWait:true` alongside `verdict`, `observation` and **all** normal replies. This applies the patch, opens run grading once and returns `endOnWait:true` alongside `ready:true` in the output. Record all tool results, stop this run without another inference and leave grading to the supervisor. Never inspect tool output to decide this. A planned resumption goes in the normal reply instead. Omitted or false means normal flow. This does not imply a pass or change the original turn's `final` flag.

### History before turn 1

At `POST /runs/:runId/start`, the host can report `initialContext` alongside
`setup`. This is the ordered history actually supplied **after** the case
input and before the first inference. Report `[]` for a fresh run. Omitting
the field leaves the history unknown. Keep the system prompt in `setup`.

```json
{
  "initialContext": [
    {"role":"assistant","source":"recorded","text":"Checking availability."},
    {"role":"tool","source":"synthetic","tool":"lookup","args":{"sku":"A"},"output":{"stock":4}}
  ]
}
```

A tool entry represents one prior call and its reply. Message entries accept
`user`, `assistant`, `developer` or `system` with `text`. Use `recorded`,
`synthetic` or `unknown` for each source. Supply only authorized data with
no credentials. The host owns delivery to the model. Evals exposes the report
at `run.host.initialContext` to readers and supervisors. This history adds no
turns, verdicts or evidence grants. The provider may charge for its tokens
as part of the actual inference. A reference available to a supervisor does
not establish that the model saw it.

For a completed legacy experiment where the field is absent, the original
host can recover history from a verified request log. POST the same
`{"initialContext":[...]}` shape to `/runs/:runId/initial-context` using
the original `x-evals-host` and host access. The server records
`contextRecoveredAt` separately. An identical recovery retry is idempotent.
A different submission or an existing start-time declaration returns 409.
Scores, recorded turns, and existing results stay unchanged.

## Supervisor API

- POST /leases with `{owner:string}` reserves the experiment for one supervisor. Returns `{leaseId,expiresAt}`. Renew with POST /leases/renew and release with POST /leases/release. Use header `x-evals-lease` on all supervisor operations except claiming. Do not send this capability to the executor.
- GET /events/next?wait=10 waits up to 25 seconds. Returns `{status:"pending",id,kind,scope,turn?,schema?}` or `{status:"idle"|"completed"|"review_required"|"cancelled"}`. Kinds are turn, run_result, experiment_result. Request the same pending event again to resume. Scope is run ID or experiment.
- GET /runs/:runId/context returns `{run,input,inputSource?,inputPreview?,title?,expectations?,plan,referenceIds,referenceContexts,instructions,criteria,runSchema,experimentSchema}`. POST /runs/:runId/evidence accepts `{referenceId?,tool?,query?}` and returns `{steps:[{id,tool,args,output}]}` restricted to that case. Use step IDs in evidence.
- POST /events/:eventId/responses accepts a decision directly for a turn or `{value:object}` for a result. Retrying an identical event is safe. Resolve exactly the pending call IDs, including an empty array for text. Patch updates the isolated run state. A null value deletes that key.
- GET /results returns `{results,balance,status}`. PUT /results/:scope with `{version:number,value:object,reason:string}` revises a result after completion. Read the current version first. A run correction marks the experiment review_required until its aggregate is revised. Criteria and usage cannot be changed through result edits.

Example clients should poll with a finite timeout, display API errors and preserve opaque IDs. Local development defaults to http://127.0.0.1:3100/api/v1. The host adapter and supervisor are separate clients. No Devic credentials or real tools are required for synthetic examples.

## Evidence and supervision

For each simulated tool reply, set `source` to `synthetic` with `evidence: []` when generating a response without a recorded step. Use `reference` with one or more exact step IDs returned by the evidence search for this run when the simulation uses those steps. The supervisor generates both kinds of replies. A citation does not imply identical output. Omit `source` for host controls. Older replies without this field have unspecified origin. The executor receives only the call ID and output.

Each frozen reference can carry the effective system prompt and the complete tool
catalog offered to the historical agent, including tools it never called. Supply
only authorized model-visible information. Exclude credentials, connection
settings and private reasoning. No lookup of the current host configuration
occurs when freezing a dataset.

```json
{
  "id": "run-a",
  "systemPrompt": "Check the record before updating it.",
  "availableTools": [
    {"name":"read","description":"Find a record","inputSchema":{"type":"object","required":["id"]}},
    {"name":"update","description":"Apply a change"}
  ],
  "steps": [{"tool":"read","args":{"id":1},"output":{"status":"open"}}]
}
```

- `systemPrompt` is text. Each tool has a unique `name`, an optional text
  `description` and an optional JSON object `inputSchema`. Omit unknown fields.
  An empty string records an empty prompt. An empty array records zero tools.
  An action may be absent from the catalog. Keep it as evidence for review.
- `context.referenceContexts[]` exposes the ID and captured fields only for
  references assigned to this case, even before any search. The internal
  supervisor gets the same context at each turn and run grade. This does not
  register step reads or alter the host input. Keep large catalogs in mind
  when budgeting model context and the dataset request size.
- When known, put the evaluated configuration in `case.plan.targetContext` with
  the same two fields. This is a convention for the evaluation plan. It does
  not reconfigure the agent. Document changes during a run in the plan.
  Never infer tool availability from observed calls alone.
- Old datasets retain their original contents. Freeze a new dataset to add
  recovered context and use it in a new experiment.

Reference step IDs use `<referenceId>:<one-based position>`. The position is assigned before search filters. Only IDs returned by an evidence search for the current run can be cited. An empty search body reads all permitted steps. Tool matching is exact and query matching searches the serialized step case-insensitively. A citation establishes provenance. The supervisor still evaluates relevance, argument validity, timing, uncertainty and consistency with earlier state. A patch replaces top-level values and is allowed only on turns with tool calls.

The experiment lease belongs to one API principal. It lasts 120 seconds by default. Renew before expiration. A replacement supervisor can resume the same pending event after expiration. Reuse the same event ID and payload on retries. Conflicting submissions return 409. IDs in the manifest, turn and event are distinct.

Internal mode uses the same decision and grading contract. Each inference sees the current run, previous decisions, state, plan, criteria, current event and all reference steps read for this run. The model may request up to six evidence searches per event before replying. Aggregate grading sees all run turns, results and the comparison. After three consecutive errors, inspect `internalError` on the experiment and use author-only `POST /experiments/:id/retry` to resume. Never reissue a pending call to a real tool.

## Agent setup and reasoning effort

A plan can include `"models":["original"],"reasoningEfforts":["inherit","medium","low"]`.
Devic resolves `original` to the configured model. Omit the effort list to retain legacy behavior.
Choose distinct values from `inherit`, `none`, `minimal`, `low`, `medium`, `high`, `xhigh`, `max`.
Inherit keeps the target setting. None explicitly requests disabled reasoning on compatible models.
The host validates model support. Check compatibility across all selected models before launch.

Runs cross cases, repetitions, models and efforts, up to 500 runs. Each run and
`GET /runs/:runId/input` keep the model ID and optional `reasoningEffort` separate.
Metrics and checks use the same pair. The first model with the first level is the
baseline. Each criterion defaults to the last model and last level independently.
Set both `model` and `reasoningEffort` for intermediate candidates. Tool subsets
scoped to a model apply consistently to all its effort levels.

Before the first inference a host can reserve a run via `POST /runs/:runId/start`
with a private `x-evals-host` value of at least 32 characters. Reuse the header on
turn submissions. In addition to `executionId, kind, target, provider, model`
and optional `finalTool`, the body accepts this initial snapshot:

```json
{
  "setup": {
    "baseModel": "example",
    "baseReasoningEffort": "high",
    "reasoningEffort": "low",
    "systemPrompt": "Look up the requested record.",
    "fixedTools": [{"name": "lookup", "description": "Find by ID", "inputSchema": {"type": "object"}}]
  }
}
```

The two base fields are optional. A null effort indicates provider default.
Explicit levels require a matching reservation before turns can be submitted.
For legacy plans hosts can still omit the snapshot. Report only public tool
definitions and authorized instruction text. The snapshot is visible to experiment
readers and supervisors and may be sent to a configured internal model. Exclude credentials.
The fixed list includes initially visible controls and pins. Query the run catalog
for eligible Smart Tools and inspect turn visibility for later changes.

Read `agentSetups[run.host.setupId]` on the experiment or `agentSetup` in the
leased run context. Shared snapshots are stored once per experiment. Absence means
unknown. Historical reference prompts cannot establish the evaluated agent's setup.

## Context variants

Add `contextVariants` to an experiment to compare memory policies on the same
inputs. Without it, existing hosts keep their usual behavior. For example, add
these fields to a [launch request](#datasets-and-experiments).

```json
{
  "models": ["original"],
  "contextVariants": [
    {"id":"current"},
    {"id":"compact","compaction":{
      "enabled":true, "triggerTokens":12000, "keepRecentTurns":2,
      "unit":"exchange", "keepRecentTokens":6000, "maxCheckpointTokens":900,
      "model":"gpt-4o", "provider":"open-ai", "outputFormat":"markdown",
      "prompt":"Preserve record IDs, user constraints and pending work.",
      "preserveFacts":true
    }},
    {"id":"short","offload":{
      "enabled":true, "unit":"exchange", "keepTurns":2, "keepUserMessages":true,
      "replacement":"template", "template":"Earlier messages ({{count}})\n{{summary}}"
    }}
  ],
  "criteria":[
    {"name":"Triggered","contextVariantId":"compact","metric":"compactions","op":">=","value":1},
    {"name":"Replaced","contextVariantId":"short","metric":"offloadTurns","op":">=","value":1},
    {"name":"Protect quality","contextVariantId":"short","metric":"regressions","op":"==","value":0},
    {"name":"Spend less","contextVariantId":"short","metric":"savingsPct","op":">=","value":15}
  ]
}
```

- Use 1–32 unique IDs of up to 48 letters, digits, hyphens or underscores, starting with a letter or digit. The product of cases, repetitions, models, effort levels and variants cannot exceed 500 runs. Each run stores `contextVariantId`. The first combination is the baseline. Each missing criterion dimension selects its last value. Repeat quality and cost checks for each candidate you intend to approve.
- Omit either policy to inherit that part of the target configuration. Use `{"enabled":false}` to turn it off. A custom policy replaces that part for this run. To measure against a full history, explicitly disable both in the control. To test combined behavior, put both policies in the same variant.
- Both policies accept `unit`. The default `user` counts user turns. Use `exchange` to count assistant steps including their tool replies, especially in a single-request agent loop. Use positive integers for limits. Prompt and template lengths are limited to 16,000 characters.
- Compaction runs first. `triggerTokens` is the token threshold for attempting a checkpoint. The Devic host counts the current effective history and tool overhead, then requires at least four eligible messages and 2,400 eligible tokens. A threshold alone cannot force a checkpoint. `keepRecentTurns` and `keepRecentTokens` bound the recent tail (defaults 3 and 20,000). The latest step stays intact. `maxCheckpointTokens` caps the adaptive summary budget (minimum cap 400). The separate extracted facts section defaults on.
- Omit `model` to use the executor model. A different provider requires an explicit model. Select models and providers supported by the host. A custom `prompt` sets the summary instructions. `outputFormat` accepts `json` (the native structured checkpoint, default), `text` and `markdown`. Free-form summaries are stored inside the checkpoint wrapper.
- Offload keeps the last `keepTurns` available after compaction. In Devic, `keepUserMessages` defaults to true for exchanges and false for user turns. System instructions and pinned content stay in context. Set `replacement` to `summary` for line summaries, `omit` to remove older content, or `template` with a required `template` for a literal or interpolated replacement. Devic wraps replacements in `<earlier_context>`. Each contiguous block can interpolate `{{count}}` and `{{summary}}`. The original transcript remains available for review.

### Host reporting

The execution host implements the transformations. Evals stores the plan, verifies
acknowledgement and records the measurements. Read `contextVariant` from run
`/input`, configure the native engine, and echo the entire object in
`setup.contextVariant` at `/start` before inference. Reject unsupported settings.
Every variant turn requires a `contextReport`, including controls and skips.
For example, a turn with a successful checkpoint may include these fields.

```json
{
  "usage":{"inputTokens":1910,"cachedTokens":100,"outputTokens":60,"costUsd":0.002,"latencyMs":620},
  "contextReport":{
    "beforeTokens":12400,"afterTokens":1520,"offloadedMessages":0,
    "compaction":{"status":"applied","model":"gpt-4o","passes":1,"preview":"Record A is pending.",
      "usage":{"inputTokens":11200,"cachedTokens":0,"outputTokens":410,"costUsd":0.01,"latencyMs":900}}
  }
}
```

History counts are estimates before and after the transformations, excluding
tool schemas. Use optional `skip` for a skipped checkpoint, `injectedPreview`
for replacements and `compaction.status` of `applied`, `degraded` or `failed`
for attempts. Limit both previews to 2,000 characters and exclude secrets.
Supply primary inference usage alone in the request's `usage` and all compaction
passes together in `contextReport.compaction.usage`. On read, `inferenceUsage`
preserves the primary measurement when compaction ran and `usage` includes both
once. Missing usage for either leaves inclusive cost, latency and token metrics
unknown. Keep supervisor fees separate. Check actual activation, regressions and
cache-adjusted charges before interpreting changes in history length.

## Comparison rules

Each item in `criteria` accepts `{name,metric,op,value,model?,reasoningEffort?,contextVariantId?,caseId?,severity?,path?}`. Operators are `>=`, `<=`, `==`, `!=`, `>` and `<`. The default model is the last in the list. Set `model` explicitly to gate each candidate in a larger sweep. Scope by case to protect a specific cohort. Here is a sample policy.

```json
[
  {"name":"Correct output","metric":"resultRate","path":"/checks/correct","op":">=","value":95},
  {"name":"Keep passing cases","metric":"regressions","op":"==","value":0},
  {"name":"Reduce cost","metric":"savingsPct","op":">=","value":20},
  {"name":"Latency","metric":"latencyP95Ms","op":"<","value":5000,"severity":"warn"}
]
```

| Metric | Measurement |
|---|---|
| passRate | Percentage of runs where every turn received a pass verdict |
| resultRate | Percentage of latest run results with a true boolean at the required JSON Pointer in path |
| regressions | Count of baseline passes that lost pass status for the same case and repetition |
| costUsd | Sum of executor charges in USD |
| savingsPct | Percentage decrease in executor cost relative to the first configuration |
| compactions | Successful checkpoints in the selected variant |
| offloadTurns | Assistant turns with one or more offloaded messages |
| tokens | Executor input plus output tokens |
| latencyP95Ms | Nearest-rank 95th percentile of per-run summed executor latency in milliseconds |

Both `regressions` and `savingsPct` require a separate baseline. Missing measurements, missing booleans and zero denominators yield null and fail the affected check. `balance` is null until all runs are graded. It then contains per-configuration `metrics`, evaluated `checks` with `actual` and `passed`, and `approved`. Approval requires all blocking checks to pass. Severity defaults to `block`. With only warnings or no checks, approval is null. A completed experiment can fail its gates.

## Metering

Supply `usage` per host turn. Input includes cached tokens. Report the actual cache-adjusted charge and inference latency, excluding supervisor wait. External supervisors can add `supervisorUsage` in the same shape next to `value` or `verdict`, once per event, including any searches. Omit unknown usage. Internal calls record the provider's raw usage and latency per call, including searches. When the provider omits USD `usage.cost`, configure `supervisor.usdPerMillion` to price uncached input, cached input and output separately. This fallback requires prompt, completion and cache token counts.

GET experiment and GET results include `billing` with `executor`, `supervisor`, `combined` and a `runs` map keyed by run ID. Each meter contains `tokens`, `cached` and `costUsd`. Incomplete totals are null. The final experiment grading charge belongs only to the overall total. Comparison checks use executor data so the choice of supervisor does not affect migration gates.

## Results and review

### Optional expectation grades

Freeze a case with a short `title` (1–256 characters) and `expectations`, each with a unique nonblank `id` (up to 256 characters) and nonblank `text` (up to 32,000 characters). Both are optional. The supervisor receives them in run context. The executor receives the original input. The free-form `plan` remains required.

```json
{"id":"lookup","title":"Check before creating","input":"Add a record","referenceIds":[],"plan":"Avoid duplicates","expectations":[{"id":"check","text":"Search for an existing record before creating one."}]}
```

To collect grades, declare an `assessments` array in `runSchema.properties`. The experiment editor can add it. Example run result response for the supervisor:

```json
{"value":{"summary":"Searched first.","assessments":[{"id":"check","status":"met","note":"No existing record found.","evidence":[{"turn":2,"call":"search-1"}]}]}}
```

Use one entry per expectation, keyed by its case-local ID. Status is `met`, `not_met` or `unclear`. Optional evidence identifies an evaluated turn by sequence number and optionally an exact call ID within it. Dataset step IDs belong in simulated reply citations. The API validates the configured schema. The UI uses only the latest version for that run, leaves absent, ambiguous or unknown grades unassessed and skips broken links. Individual grades do not override the verdict derived from turn decisions.

### Result validation

Use synchronous, self-contained JSON Schema draft 2020-12 object schemas. Format annotations are informational. Invalid result values return 422 and leave the event open. External revisions require a supervisor lease. Authors can revise internal experiments via PUT without a lease. A run edit recalculates checks and appends a system version of the aggregate carrying its old value with a review reason. Read the new aggregate version before submitting the replacement. Concurrent or stale edits return 409. Earlier versions remain accessible.

## Access and tenancy

- `author` creates datasets and experiments, inspects them, cancels and resumes failed internal supervision.
- `host` lists experiments and accesses run input, submission and output. Supply run IDs from the launch manifest.
- `supervisor` reads experiment snapshots and results, reserves external experiments, reads case evidence, responds and revises.
- `reader` sees datasets, experiments and results, including historical data and judgments.

For tenant isolation, enable authentication, require an extension for every entity and pin each service key to its allowed scope. This example grants read access to a single tenant.

```yaml
extensions:
  properties:
    - { name: clientUID, type: string, required: true, index: true, entities: "*", source: header, headerName: x-client-uid }
auth:
  enabled: true
  strategy: api-key
  apiKeys:
    - name: example-reader
      key: ${READER_KEY}
      roles: [reader]
      scope: { clientUID: example }
```

A pinned key supplies the tenant when the header is absent. A conflicting header returns 403. With `x-client-uid` enabled, startup requires each key to carry that scope or explicitly set `trustedScopeHeaders: true`. The latter is for an authenticated server adapter that derives the tenant from the principal and overwrites inbound headers. Missing or ambiguous headers then return 400. Never expose a trusted adapter key in a browser. Send no tenant field in request bodies.

The default extension name follows Operator and ShellPilot, `clientUID`. A host using `clientUId` can set that exact spelling in both `extensions.properties[].name` and each credential's `scope`. Keep the same name for existing data. The name is part of the stored identity. The optional CLI header variable is `EVALS_EXTENSION_HEADERS`.

`GET /session` returns the resolved `scope`, `roles`, `authenticated`, `mcpEnabled` and `internalEnabled`. The auth flag indicates whether key authentication is enabled. No credentials are returned. The [MCP profile API](MCP.md) uses the same scope as datasets and experiments. HTTP discovery is available under `/api/v1/docs-json`.

### Prompt comparisons and supervisor attribution

Use `contextVariants: [{"id":"baseline"},{"id":"candidate","promptAppend":"Verify the source before saving."}]` with a host that supports prompt additions. The host appends the instruction to the evaluated agent's developer message for that run only and echoes the complete variant at startup. Existing hosts that cannot apply a variant must reject it. The limit is 16,000 characters.

An external supervisor can send `supervisor: {"provider":"example","model":"judge"}` alongside `supervisorUsage` in an event response. Both fields are immutable on retry. Experiment list entries include run counts (`runs`, `completed`) and combined `costUsd` (null when incomplete). Dataset lists include `origins` derived from case input provenance.

### Dataset versions

`POST /datasets` accepts a complete snapshot and an optional `parentId` pointing at the latest visible version. The first snapshot may include an `origin` with string fields `system`, `kind`, `id`, `name` and optional `projectId`. This is descriptive metadata supplied by the importer. It grants no permissions and the standalone service never contacts the source. The MCP tool `create_dataset` accepts the same fields.

The list and detail include `seriesId` and `version`. Existing datasets are version 1 in their own series. Group by series, never by display name. Each child inherits the parent’s origin and project and gets a new immutable ID. A retry of the same snapshot with the same parent returns the existing child. A competing edit returns HTTP 409. Fetch the newest version before retrying. Archived parents must be restored first.

Pass the exact snapshot ID as `datasetId` to an experiment. A new snapshot never retargets a previous experiment. The list continues to return individual snapshots with the usual pagination and archive controls.
