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
