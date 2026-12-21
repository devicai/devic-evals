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
