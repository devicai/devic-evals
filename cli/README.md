# Devic Evals CLI

A small client for the supervisor of an external experiment. Any coding agent that
can run a command and read JSON can use it. It has no dependencies and needs Node 24.

## Install

From this repository:

```bash
cd cli
yarn link                       # adds devic-evals to the yarn global bin folder
node bin/devic-evals.js help    # or run it without installing
```

## Environment

| Variable | Use |
|----------|-----|
| `EVALS_API_URL` | Default `http://127.0.0.1:3100/api/v1` |
| `EVALS_API_KEY` | Needed when the service has authentication enabled. Use a key with the `supervisor` role |
| `EVALS_LEASE_ID` | Lease returned by `claim` |
| `EVALS_EXTENSION_HEADERS` | JSON object with the extension headers of your installation |

The key and the lease are read only from the environment. There are no options for
them, because options end up in the shell history and in process lists.

## Local run adapters

`devic-evals adapt` reads stdin and prints JSON. It runs offline with Node 24,
without service credentials, a framework install or a model. Run from the
repository root using the local CLI or replace `devic-evals` below with
`node cli/bin/devic-evals.js`. [The fixtures](../examples/traces/) are synthetic.

### Prepare a dataset

```bash
devic-evals adapt dataset --from langchain --name Books \
  < examples/traces/langchain.json > draft.json
devic-evals adapt dataset --from opentraces --jsonl \
  < examples/traces/opentraces.jsonl > sessions.json
devic-evals adapt dataset --from custom --map examples/traces/dataset-map.json \
  < examples/traces/custom.json > mapped.json
```

Each output is a draft with one case per source run. Inspect the selected
fields, scrub secrets and add expectations, grading rules and complementary
reference IDs to each plan before `devic-evals freeze < draft.json`. Remove
`plan.needsReview` after review. It is an advisory flag. The API accepts
a draft even if the flag remains. Check the service's 2 MB request limit.
All three readers accept a JSON object or array of runs. Use `--jsonl`
for one complete session per line. A malformed record fails the whole batch
with exit 2 and no partial stdout.

| Input | Supported projection |
|---|---|
| [LangChain](https://reference.langchain.com/python/langchain-core/messages/base/messages_to_dict) | A message array or `{id,messages,tools?}`. Serialized `{type,data}` or flat system, human, ai and tool messages. Parsed `tool_calls` or function calls with JSON arguments. Pair tool messages by `tool_call_id`. |
| [OpenTraces 0.9](https://www.opentraces.ai/schema/latest) | A TraceRecord with `trace_id` and ordered main-agent `steps`. Use the user input or task description, resolve `system_prompt_hash`, project `tool_definitions` and link observations by `source_call_id`. |
| Custom | Supply a JSON document with JSON Pointers for `input`, `steps`, optional `id`, `systemPrompt`, `availableTools`, and a `step` object mapping `tool`, `args` and `output` relative to each paired record. |

These are field-level adapters. They check the data required by Evals and
ignore unrelated provider fields. Use complete assistant messages and a
single initial user request. Split multi-request conversations, changing
prompts or subagent sessions explicitly. Avoid feeding partial streams or
provider spans to these readers. For LangChain and OpenTraces, missing,
duplicate and orphaned tool results are errors. Parallel calls retain their
original call order. Text outputs stay text. A summary alone cannot stand
in for an observation. Verify that an empty catalog really means no tools
were offered. SDK defaults can serialize unknown tools as an empty list.

The reference ID comes from the source run, falling back to `run-N` for
unnamed LangChain and custom inputs. Prefer stable IDs when combining batches.
For message traces, `plan.source.turns` preserves assistant text, source
indices and ordered call IDs. For example, the first call in `books-1` is
`books-1:1` even though its result arrived second. Keep observed answers
separate from expected answers. Converted reference steps become eligible
for evidence searches after the dataset is frozen.

### Connect a running host

1. Read the [run input](../API.md#host-api). Configure the original agent
   with the selected model, effort and optional context variant. A host
   without support for a requested policy should stop before inference.
2. Reserve the run with `start(binding)` on the [example host](../examples/host.mjs).
   Use one instance per run. It keeps the reservation key in memory. Report
   the actual setup and acknowledge the applied policy in `setup.contextVariant`.
   Set `binding.initialContext = []` when starting from user input alone.
   If replaying history, declare [the exact exchanges](../API.md#history-before-turn-1).
   Keep reference steps private to the supervisor when testing tool selection.
3. Before dispatching any business tool, convert each complete assistant
   message using `adapt turn --from langchain --seq 1` or
   `adapt turn --from opentraces --seq 1`. The latter accepts an agent step
   before any observations. Sequence starts at one. Use the same sequence
   on retry. Only pass `--final` for the terminal text answer.
4. Send the resulting turn through `exchange(turn)`. Feed only its matched
   replies through `adapt replies --to langchain` or
   `adapt replies --to opentraces`. The input is a reply array or the
   ready output envelope from the API. Outputs are serialized ToolMessages
   or Observations. JSON values become content strings. Wait on pending
   output and stop on error. Keep the real tool dispatcher disconnected.
5. To inspect the conversation later, use the authorized supervisor session.

```bash
devic-evals context "$experiment" "$run" | devic-evals adapt transcript --to langchain
devic-evals context "$experiment" "$run" | devic-evals adapt transcript --to opentraces
```

Exports include the prompt when available, user input, assistant turns and
matched outputs. They omit assessments, citations, plans and billing. The
original conversation can differ from what the model saw after compaction.
Exports mark simulated data in OpenTraces metadata or LangChain response
metadata. Never present these as real production references.

### Map your own runtime

Every configured pointer must resolve. An empty pointer means the current
object. Use `~1` for a slash and `~0` for a tilde. No expressions are executed.
For a custom turn, map `text`, `calls` and the relative `call` fields
`id`, `tool` and `args`. Optional `message` selects an inner message.
All formats accept `usage`, `visibleTools` and `contextReport` as canonical
top-level fields or as nested mappings relative to the input root.

```bash
devic-evals adapt turn --from custom --seq 2 --final \
  --map examples/traces/turn-map.json < examples/traces/turn.json
printf '%s\n' '[{"id":"a","output":"Shelf 1"}]' | \
  devic-evals adapt replies --to custom --map examples/traces/reply-map.json
```

The [turn map](../examples/traces/turn-map.json) adapts a host's memory
measurements to [contextReport](../API.md#host-reporting). Use a map without
`compaction` when no checkpoint was attempted. The host chooses when to
compact, runs the summarizer and injects its result before model inference.
The CLI validates reported counts, status and usage. Never fabricate costs
or infer a checkpoint from a shorter history. Supply primary usage separately
from compactor usage. The reply map sees only `id` and `output` per reply.

Node hosts can import `toTurn(message, {from, seq, final, map})` and
`fromReplies(replies, to, map)` from [the local module](src/adapters.js).
The [integration fixture](../test/adapters.mjs) exercises the whole contract
against a disposable API using scripted inference and synthetic charges.

## Author and review commands

Use an author key for `freeze < dataset.json` and `launch <idempotencyKey> < experiment.json`.
Both accept the payloads in [API.md](../API.md). Use a new request ID for each experiment
and preserve it on retries. `inspect <experimentId>` and `dataset <datasetId>` read
snapshots with author or reader access. These commands do not send a lease.

## Projects, goals and archive

```sh
devic-evals list projects
devic-evals create-project < project.json
devic-evals project "$PROJECT"
devic-evals set-goals "$PROJECT" < goals.json
devic-evals assign datasets "$DATASET" "$PROJECT"
devic-evals list experiments --project "$PROJECT" --include-archived
devic-evals archive runs "$RUN" --experiment "$EXPERIMENT"
devic-evals list runs --experiment "$EXPERIMENT" --include-archived
devic-evals restore runs "$RUN" --experiment "$EXPERIMENT"
```

Use the [project example](../API.md#projects-goals-and-archiving) for project.json and its goals object for goals.json. Add `projectId` to a freeze or launch request. Provide launch `goals` to replace project defaults. Check `goalReport` in results. Use `assign experiments` for an existing experiment or `none` as project ID to ungroup. Archive and restore also accept projects, datasets and experiments without the experiment flag. Direct reads retain archived evidence.

## Tool catalogs

Each experiment has its own catalog. Authors can prepare a
[draft](../API.md#tool-catalogs) before the dataset exists. Set
`experiment` to the returned experiment ID. Use the same key and name
with `draftId` in the launch plan. You can also launch directly with
an embedded `catalog`. Define `toolSubsets` on the launch plan to limit
specific runs, for example `[{"caseId":"lookup","repetition":2,"tools":[]}]`.

```bash
devic-evals draft "$key" < draft.json
devic-evals catalog summary "$experiment"
devic-evals catalog search "$experiment" --query email --limit 5 --page 1
devic-evals catalog describe "$experiment" find_contact
devic-evals launch "$key" < experiment.json
devic-evals catalog search "$experiment" --run "$run" --query email
devic-evals catalog state "$experiment" --run "$run" --turn 3
devic-evals catalog replay "$experiment" --run "$run" --turn 1
```

A supervisor-only key needs `EVALS_LEASE_ID` and `--run` on every lookup.
The run filter applies to summary, search and describe. Add
`--reference "$reference"` to state or replay to read a historical step.
State precedes the numbered action. Replay shows the actual page.
Private searches never load anything or grant evidence IDs.

## Store and review the original conditions

Before `freeze`, include the effective `systemPrompt` and `availableTools` on
each reference using the [reference format](../API.md#evidence-and-supervision).
Capture tools even if unused. Leave the field out if the export lacks the
catalog. Use `[]` only when the agent had no tools. Keep the evaluated agent's
own instructions and catalog separate in the case plan's `targetContext`.

During supervision, `devic-evals context "$experiment" "$run"` includes a
`referenceContexts` array keyed by reference ID. For read-only review,
`source` returns `referenceContext` alongside the recorded step. A missing
field means its value was unknown when the dataset was frozen.

## Compare context settings

Use `devic-evals launch "$key" < experiment.json` with the
[contextVariants example](../API.md#context-variants). The execution host must
support the requested policies. Use `inspect "$experiment"` to match
`runs[].contextVariantId` to `contextVariants[].id` and read each
`turns[].contextReport`. Check the policy in `context "$experiment" "$run"`
under `agentSetup.contextVariant`. Run `results "$experiment"` to review
`balance.metrics` and `balance.checks`. Use `compactions` and `offloadTurns`
to require activation. The executor totals include the compactor charge.

## Trace a simulated reply to the dataset

With a reader or author key, use `inspect` to find the evaluated run ID and the
citation in `runs[].turns[].decision.replies[].evidence[]`. For example, if it
contains `orders:west:3`, use the exact ID including its final position.

```bash
devic-evals inspect "$experiment"
devic-evals source "$experiment" "$run" 'orders:west:3' --full
```

`source` reads the experiment and its frozen dataset without a lease. It only
resolves steps cited in this run and assigned to its case. Each `citations[]`
item gives the turn, call ID, simulated output and `sameOutput` comparison with
`recordedStep.output`. A match describes JSON equality, regardless of key order.
The recorded reference may be a partial or synthetic trace.

- Open `datasetPath` on your Evals frontend to jump to the recorded step.
- Use `--full` for the whole reference in `reference.steps`. Omit it for a compact response.
- To follow the ID by hand, read `devic-evals dataset "$datasetId"` with the
  experiment's `datasetId`. Split on the last colon. Select the reference with
  ID `orders:west` and its third recorded step, `steps[2]`. Position counts
  all recorded steps before filtering, independently of the evaluated turn.
- For each simulated tool reply, set `source` to `synthetic` with `evidence: []` when generating a response without a recorded step. Use `reference` with one or more exact step IDs returned by the evidence search for this run when the simulation uses those steps. The supervisor generates both kinds of replies. A citation does not imply identical output. Omit `source` for host controls. Older replies without this field have unspecified origin. The executor receives only the call ID and output.
- During live supervision, use `evidence` to read case steps before citing them.
  This leased search updates the run's evidence history. The read-only `source`
  command cannot authorize a new citation.

## Commands

Either type of response may include optional top-level `supervisorUsage` for the event. See [metering](../API.md#metering).

| Command | stdin |
|---------|-------|
| `claim <experimentId> --owner <name> [--format json\|env]` | |
| `renew <experimentId>` | |
| `release <experimentId>` | |
| `next <experimentId> [--wait 0-25]` | |
| `context <experimentId> <runId>` | |
| `evidence <experimentId> <runId>` | `{"referenceId"?, "tool"?, "query"?}` |
| `respond <experimentId> <eventId>` | a decision, or `{"value": {...}}` |
| `results <experimentId>` | |
| `revise <experimentId> <scope>` | `{"version", "value", "reason"}` |

`claim` prints the lease. `--format env` prints it as shell assignments, so it can
go to a private file instead of the screen:

```bash
session=$(mktemp)               # only its owner can read it
devic-evals claim "$experiment" --owner "my-agent" --format env > "$session"
set -a; . "$session"; set +a
devic-evals next "$experiment" --wait 20
```

Answering a turn:

```bash
devic-evals respond "$experiment" "$event" <<'JSON'
{
  "verdict": "pass",
  "observation": "Looks up the order the customer asked about",
  "replies": [
    { "id": "call-1", "output": { "status": "delayed" }, "evidence": ["orders:1"] }
  ],
  "patch": { "lastOrder": "A-100" }
}
JSON
```

## Output

Answers are JSON on stdout. Errors are one JSON line on stderr:

```json
{"error":{"code":"api","status":409,"message":"Stale result version"}}
```

| Exit code | Meaning |
|-----------|---------|
| 0 | Done |
| 1 | The API rejected the request. `status` and `message` say why |
| 2 | Wrong usage. Nothing was sent |
| 3 | No usable answer: timeout, connection failure or a body that is not JSON. A write may have been applied |

After exit code 3, `respond` can be repeated with the same body. Before repeating
`revise`, read `results`: the new version may already be there.

`--timeout <seconds>` changes the time limit, which is 30 seconds by default. `next`
always waits at least 5 seconds more than `--wait`.

## Checks

```bash
yarn check
yarn test
```

The tests start the real command against a local HTTP server with synthetic data.

The skill in [`../skills/devic-evals-supervisor`](../skills/devic-evals-supervisor/SKILL.md)
teaches an agent how to supervise with these commands.

## Initial user messages

Keep the entire user value in `cases[].input`. Use `inputPreview` for an optional short display. The adapter marks original imported messages with `inputSource.kind="reference"`, their reference ID and SHA-256. Simulated transcripts without reliable origin stay unclassified. If you edit a question, replace the whole source with `{"kind":"synthetic","generator":"Claude Code"}`. You may retain evidence references.

An external supervisor can compose the message directly. To spend one internal supervisor inference on a draft, run the following command and review its output.

```sh
echo '{"instructions":"Ask for an exchange without giving an order number"}' | devic-evals generate-input
```

Copy `input` and `inputSource` to the case before `devic-evals freeze < dataset.json`. Inspect the saved fields with `devic-evals dataset "$DATASET_ID"` or use `devic-evals context "$EXPERIMENT_ID" "$RUN_ID"` with an active lease. See the [complete mixed dataset example](../API.md#initial-user-messages).
