# Evaluation protocol v1

The service lives under `/api/v1`. All payloads use JSON. Set `x-api-key` when authentication is enabled. Trusted adapters supply any configured extension headers such as `x-client-uid`. Identifiers are opaque strings. Errors use HTTP status and `message`. Lists return `{data,pagination:{total,offset,limit,hasMore}}`.

## Datasets and experiments

- POST /datasets freezes `{name, cases:[{id,input,plan,referenceIds:string[]}],references:[{id,systemPrompt?,availableTools?,steps:[{tool,args,output}]}]}`. GET /datasets and GET /datasets/:id retrieve immutable versions. Use only authorized evidence. Cases may use arbitrary JSON for input and plan.
- POST /experiments with header `Idempotency-Key` creates an experiment from `{name,datasetId,mode:"external"|"internal",models:string[],repetitions:number,runSchema,experimentSchema,criteria:[],instructions?:string}`. The two schemas are JSON Schema objects. Models are ordered, baseline first. The host owns execution and selects a run from the returned manifest.
- GET /experiments?limit=20&offset=0 lists summaries `{id,name,mode,status,createdAt,models,datasetId}`. GET /experiments/:id returns the summary plus `{runs,runSchema,experimentSchema,criteria,instructions,results,balance}`. The rest of the paths below are relative to /experiments/:id.
- Each run has `{id,caseId,model,repetition,status,turns,state}`. Status is ready, waiting, grading, completed or cancelled. A turn is `{id,seq,text,calls:[{id,tool,args}],final,usage?,decision?}`. A decision has `{verdict,observation,replies:[{id,output,evidence?:string[],assessment?:object}],patch?:object}`. Verdict is pass, fail or review. Usage is `{inputTokens,cachedTokens,outputTokens,costUsd,latencyMs}`. Results are append-only `{scope,version,value,author,createdAt,reason}`. Scope is run ID or experiment. Experiment status is running, grading, completed, review_required or cancelled.
- POST /cancel stops further work.

## Tool catalogs

Authors can `POST /catalogs` with an immutable snapshot. The returned summary
includes a scoped ID, tool count, initial names, groups (up to 30) and version.
Identical submissions in the same scope reuse the ID. Use the ID for all links.
Keep credentials, transport settings and private reasoning out of definitions.

```json
{
  "name": "Directory",
  "version": "v1",
  "initiallyLoaded": [],
  "tools": [{
    "name": "find_contact",
    "group": "Directory",
    "description": "Find a contact by email",
    "inputSchema": {"type":"object","required":["email"]}
  }]
}
```

Authors and readers can plan before launching. Use `GET /catalogs?offset=0&limit=20`
for summaries and `POST /catalogs/:id/query` for private lookups. A supervisor-only
key needs a live `x-evals-lease` and both `experimentId` and `runId` in the body
for every lookup. It can access only the target, run and assigned reference catalogs.
All five operations leave the executor and the evidence read list unchanged.

| Body fields | Result |
|---|---|
| `{"op":"summary"}` | Snapshot metadata |
| `{"op":"search","query":"email","page":1,"limit":5}` | Ranked names, groups and short descriptions. Limit 1–25, default 10. Empty query browses the index |
| `{"op":"describe","names":["find_contact"]}` | Definitions for 1–10 exact names |
| `{"op":"state","experimentId":"…","runId":"…","turn":3}` | Loaded and discovered names immediately **before** turn 3 |
| `{"op":"replay","experimentId":"…","runId":"…","turn":1}` | Actual search arguments, names, source and output at turn 1. Returns 404 if missing |

For state and replay, add `referenceId` to interpret the number as a one-based
reference step. A reference can carry `catalogId` in place of inline `availableTools`.
On each reference step, keep the exact args and output and optionally include
`control: {kind:"search"|"load"|"remove", names:string[], source:"recorded"|"native"|"recomputed"}`.
Use the names actually returned, admitted or removed. Missing captures cannot establish
the tool set. A state inferred from control history is only as complete as that history.

An experiment can select `catalog: {id, mode:"replay"|"dynamic"}`. The host reads
the selection with the run input. Only the host can fetch the full selected snapshot
at `GET /experiments/:id/runs/:runId/catalog`. Replay supplies recorded search pages
from the matching reference named by `case.plan.replayReferenceId` or the sole
matching reference. An ambiguous reference supplies no pages. The host checks
authorization and exact query and pagination before reuse. Label any fresh fallback
`recomputed`. Dynamic runs use the host's discovery logic. Neither mode enables
business calls. An unbound host can register its own snapshot and attach its
ID to the turn.

Send `catalogId` and `visibleTools` (names in the model request) on each turn.
A host-resolved call uses the step control shape plus `control.output`. Supervisors
still grade it and reply with `output:null`. The service preserves the authoritative
control output. Only business outputs come from the supervisor. The internal
supervisor can request `{"catalogQuery":{"id":"…","op":"search","query":"email"}}`
or any other lookup during a turn or run grade. The six lookups per event are
shared with evidence reads. Lookup results expire after that event.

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

## Host API

- GET /runs/:runId/input returns the initial input, model and optional catalog selection. The host keeps its original prompt and tools.
- POST /runs/:runId/turns appends one turn with a stable id, integer seq starting at 1, text, calls, final and optional usage. Include every assistant message. A terminal turn has no calls.
- GET /runs/:runId/turns/:turnId/output returns `{ready:false}` or `{ready:true,replies:[{id,output}]}`. Wait until ready, never fall back to real tools. Only deliver replies to the executor.

## Supervisor API

- POST /leases with `{owner:string}` reserves the experiment for one supervisor. Returns `{leaseId,expiresAt}`. Renew with POST /leases/renew and release with POST /leases/release. Use header `x-evals-lease` on all supervisor operations except claiming. Do not send this capability to the executor.
- GET /events/next?wait=10 waits up to 25 seconds. Returns `{status:"pending",id,kind,scope,turn?,schema?}` or `{status:"idle"|"completed"|"review_required"|"cancelled"}`. Kinds are turn, run_result, experiment_result. Request the same pending event again to resume. Scope is run ID or experiment.
- GET /runs/:runId/context returns `{run,input,plan,referenceIds,referenceContexts,instructions,criteria,runSchema,experimentSchema}`. POST /runs/:runId/evidence accepts `{referenceId?,tool?,query?}` and returns `{steps:[{id,tool,args,output}]}` restricted to that case. Use step IDs in evidence.
- POST /events/:eventId/responses accepts a decision directly for a turn or `{value:object}` for a result. Retrying an identical event is safe. Resolve exactly the pending call IDs, including an empty array for text. Patch updates the isolated run state. A null value deletes that key.
- GET /results returns `{results,balance,status}`. PUT /results/:scope with `{version:number,value:object,reason:string}` revises a result after completion. Read the current version first. A run correction marks the experiment review_required until its aggregate is revised. Criteria and usage cannot be changed through result edits.

Example clients should poll with a finite timeout, display API errors and preserve opaque IDs. Local development defaults to http://127.0.0.1:3100/api/v1. The host adapter and supervisor are separate clients. No Devic credentials or real tools are required for synthetic examples.

## Evidence and supervision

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

## Comparison rules

Each item in `criteria` accepts `{name,metric,op,value,model?,caseId?,severity?,path?}`. Operators are `>=`, `<=`, `==`, `!=`, `>` and `<`. The default model is the last in the list. Set `model` explicitly to gate each candidate in a larger sweep. Scope by case to protect a specific cohort. Here is a sample policy.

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
| savingsPct | Percentage decrease in executor cost relative to the first model |
| tokens | Executor input plus output tokens |
| latencyP95Ms | Nearest-rank 95th percentile of per-run summed executor latency in milliseconds |

Both `regressions` and `savingsPct` require a separate baseline. Missing measurements, missing booleans and zero denominators yield null and fail the affected check. `balance` is null until all runs are graded. It then contains per-model `metrics`, evaluated `checks` with `actual` and `passed`, and `approved`. Approval requires all blocking checks to pass. Severity defaults to `block`. With only warnings or no checks, approval is null. A completed experiment can fail its gates.

## Metering

Supply `usage` per host turn. Input includes cached tokens. Report the actual cache-adjusted charge and inference latency, excluding supervisor wait. External supervisors can add `supervisorUsage` in the same shape next to `value` or `verdict`, once per event, including any searches. Omit unknown usage. Internal calls record the provider's raw usage and latency per call, including searches. When the provider omits USD `usage.cost`, configure `supervisor.usdPerMillion` to price uncached input, cached input and output separately. This fallback requires prompt, completion and cache token counts.

GET experiment and GET results include `billing` with `executor`, `supervisor`, `combined` and a `runs` map keyed by run ID. Each meter contains `tokens`, `cached` and `costUsd`. Incomplete totals are null. The final experiment grading charge belongs only to the overall total. Comparison checks use executor data so the choice of supervisor does not affect migration gates.

## Results and review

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
