# Devic Evals

Run an agent in its usual runtime and give it simulated tool responses. An external coding agent or an internal model supervises the experiment, inspects historical examples and assesses each assistant message. The service stores the conversation, isolated simulated state and versioned results in MongoDB.

[API contract](API.md) · [Host adapter](examples/host.mjs) · [CLI](cli/README.md) · [Agent skill](skills/README.md) · [Frontend](frontend/README.md) · [MCP tools and profiles](MCP.md)

Devic Evals runs independently of Devic. [Start a local instance](#try-a-complete-experiment) or connect to a running instance with the [local CLI](#install-the-cli-from-source) or [HTTP API](#use-the-http-api-directly).

## Initial user messages

Store the complete message in each case. The dataset and the run timeline show its origin, an optional preview and a link to the original reference. Choose **Show full input** for long messages. An external supervisor can write a synthetic question directly. With an internal supervisor configured, **Generate synthetic input** in the case editor creates a draft for review. Freeze it once to compare models on the same input. See [input sources and generation](API.md#initial-user-messages).

## Try a complete experiment

You need Docker Compose and Node 24. From the repository root, run these commands in one shell.

```bash
export MODULE_API_KEY="$(openssl rand -hex 32)"
export EVALS_API_KEY="$MODULE_API_KEY"
export EVALS_API_URL=http://127.0.0.1:3100/api/v1
docker compose up --build -d --wait
curl --retry 10 --retry-connrefused --retry-delay 1 -fsS http://127.0.0.1:3100/health/ready
node test/demo.mjs
```

The smoke test writes a synthetic experiment in the local database. A scripted host creates a record and reads it back using the generated ID. A CLI client reads evidence, answers both calls, grades the final message and submits both results. The test verifies costs and state. No model account is required.

Open the [frontend](http://127.0.0.1:5173) and enter the local key. Select **Remember on this browser** on a trusted device to reuse it across tabs and visits. The browser uses the same origin for the API, [Swagger](http://127.0.0.1:5173/api/v1/docs) and [Streamable HTTP MCP](http://127.0.0.1:5173/api/v1/mcp). No key is embedded in the build. Stop the services with `docker compose down`. The database volume persists.

To supervise manually, run `node examples/demo.mjs` instead of the smoke test. Give the printed experiment ID to an agent with the [supervisor skill](skills/devic-evals-supervisor/SKILL.md) and the CLI environment. The demo host waits up to five minutes per assistant message. The supervisor must finish both grades after the host exits.

## Connect to a running instance

Both clients use the same service. Set `EVALS_API_URL` to its API root, including `/api/v1`. The Compose example above already sets both variables. For another authenticated instance, load its key into `EVALS_API_KEY` from your environment or secret manager. A reader key is enough for the examples below.

```bash
export EVALS_API_URL=http://127.0.0.1:3100/api/v1
```

### Install the CLI from source

The [CLI source](cli/) ships in this repository. It requires Node.js 24 or later and uses only Node built-ins. From the repository root, install the local directory to make `devic-evals` available on your PATH. This works offline and requires no build or registry package.

```bash
npm install --global --offline ./cli
devic-evals help
devic-evals list experiments
```

Alternatively, run the same client directly from the checkout without installing it.

```bash
node cli/bin/devic-evals.js list experiments
```

Copy an experiment ID from `data[].id` into `EXPERIMENT_ID`. Run `devic-evals results "$EXPERIMENT_ID"` to read its results. See the [CLI guide](cli/README.md) for authoring and supervision commands.

### Use the HTTP API directly

Any HTTP client can call the service without Node.js or the CLI. These curl examples list experiments and fetch results for an ID from the first response. The helper sends the key through standard input and omits the header when authentication is disabled.

```bash
evals_get() {
  if [ -n "${EVALS_API_KEY:-}" ]; then
    printf 'x-api-key: %s\n' "$EVALS_API_KEY" | curl -fsS -H @- "$EVALS_API_URL/$1"
  else
    curl -fsS "$EVALS_API_URL/$1"
  fi
}

evals_get experiments
printf '\nEnter an experiment ID from data[].id > '
read -r EXPERIMENT_ID
evals_get "experiments/$EXPERIMENT_ID/results"
```

See the [REST contract](API.md) or [local Swagger UI](http://127.0.0.1:3100/api/v1/docs) for request bodies, roles and endpoints. Creating an experiment returns a run manifest. Your [host](#how-to-integrate-a-host) executes those runs.

## Organize evaluations

Use **Projects** to group datasets and experiments by agent or assistant. Set defaults for cost, pass rate, time between messages, run duration and tokens. Review the measured values in the experiment summary. The synthetic `examples/reasoning-effort.mjs` example includes one missed goal. The **Show archived** filter restores visibility without changing the historical sample. See [projects and goals](API.md#projects-goals-and-archiving) for exact semantics.

## Compare compaction and context offload

In **New experiment**, choose **Compare context settings** or add
[context variants](API.md#context-variants) to a launch request. Compare the
same cases with different summary models, prompts, output formats, token
thresholds and recent history windows. A compatible host applies the settings.
Check activation and compaction charges in **Context management** and open
each turn for checkpoint and replacement previews.

With the local API running and the environment above configured, run
`node examples/context-variants.mjs` to create a synthetic project with four
policies. The example scripts all metrics and one lost identifier so you can
review a regression without calling a model.

## Bring your own traces

Convert [LangChain messages, OpenTraces sessions or custom JSON](cli/README.md#local-run-adapters)
locally with Node 24. From the repository root, try the synthetic example.

```bash
node cli/bin/devic-evals.js adapt dataset --from langchain --name Books \
  < examples/traces/langchain.json > draft.json
```

Review and complete the case plans before freezing the dataset. For live runs,
the same CLI converts assistant turns and simulated tool replies in both
directions. Your host applies context policies and supplies measurements.
No framework SDK, Devic account or network is required for conversion.

## How to integrate a host

1. Have an authoring agent inspect authorized historical executions in the source system. Record coverage, gaps, replay suitability, input, prompt, tools, event dependencies, expectations and relevant reference IDs in each case. The agent determines evidence sufficiency. The API checks that references exist.
2. Freeze the dataset, then launch an experiment. Supply model IDs, repetitions, JSON Schemas for both kinds of result and [acceptance criteria](API.md#comparison-rules). Launch returns a manifest with one run per case, model and repetition.
3. Tag executions in your host with the experiment and run IDs. Keep its inference loop, settings, permissions and metering. Bind the [HTTP adapter](examples/host.mjs) at the tool dispatch boundary **before any side effect**. Call `input()` and submit every assistant message using `exchange(turn)`, including text-only messages and the final turn. Only simulated outputs go back into the conversation. Stop or retry the same turn on errors. Never fall back to live tools.
4. An external supervisor can resume from each run's history, read evidence and supply judgments via the CLI. The internal supervisor reconstructs that context for each model call. The frontend shows decisions, simulated replies, costs, results and revision history. Use the result schemas to request evidence-backed recommendations for prompts and tools.

A runtime can reserve a new run with `POST /experiments/{id}/runs/{run}/start` before invoking a model. Send `executionId`, `kind`, `target`, `model`, `provider` and optionally `finalTool` as JSON. Generate a fresh random UUID for the `x-evals-host` header and keep it private. Only the winning host can submit turns, using the same header on every POST to `turns`. A competing launch returns 409. A single call to the declared final tool can carry `final: true` and still requires a simulated reply. Existing unbound hosts keep the text-only final turn contract. If a host is lost, cancel the experiment and launch a fresh one.

The service runs independently of Devic. This repository contains the host adapter and a scripted host. Connecting an actual runtime, selecting its model and isolating non-tool side effects such as notifications, memory or webhooks are responsibilities of the integrator.

## Evaluate tools that require discovery

Each experiment owns a Smart Tools catalog for one agent. Prepare an
experiment draft to search during planning or include the catalog at launch.
Choose run subsets by case, model and repetition. Open **Smart Tools** on
the experiment to see the full index. In **Runs**, select the tool count to
inspect a specific subset. The timeline shows the tools visible before each
turn. Private searches never change what is loaded.
See the [catalog protocol](API.md#tool-catalogs) and [CLI guide](cli/README.md#tool-catalogs).
The default ranker runs locally. Any host can implement the discovery controls.

## Local development

Use Node 24, Yarn Classic and MongoDB on localhost. Copy `config.example.yml` to `config.yml`, then run `yarn install --frozen-lockfile`, `yarn build` and `yarn start:prod`. The standalone configuration listens on loopback with authentication disabled. Export `DATABASE_URI` to change the database. The API index is at [Swagger](http://127.0.0.1:3100/api/v1/docs). See [contributing](CONTRIBUTING.md) for checks.

For internal supervision enable both `auth.enabled` and `supervisor.enabled` in your local config. Export `MODULE_API_KEY`, `EVALS_CHAT_ENDPOINT` (full HTTPS chat completions URL), `EVALS_MODEL` and `EVALS_MODEL_API_KEY`. Set `EVALS_API_KEY` to the local module key for the demo. Run `node examples/demo.mjs --internal`. This sends experiment content to the configured provider and can incur charges. Use an approved provider that supports JSON object responses. Compose uses a separate configuration with internal inference disabled.

## Management and client isolation

Authors can create datasets, configure and cancel experiments and manage MCP profiles in the frontend. Readers can inspect cases, conversations and results. The [REST API](API.md) and [MCP server](MCP.md) share the same application methods, checks and scoped database. The CLI continues to work with the same API.

By default the service runs in one standalone workspace. To try two isolated clients in a **fresh** Compose project, use these environment variables before starting the stack. Use a separate port pair if another instance is running.

```bash
export COMPOSE_PROJECT_NAME=devic-evals-tenants
export EVALS_CONFIG_FILE=./config.tenants.yml
export MODULE_API_KEY="$(openssl rand -hex 32)"
export SECOND_API_KEY="$(openssl rand -hex 32)"
export CLIENT_UID=example-one SECOND_CLIENT_UID=example-two
docker compose up --build -d --wait
yarn install --frozen-lockfile
node test/compose.mjs
```

[config.tenants.yml](config.tenants.yml) adds the required, indexed `clientUID` string extension to every entity. Each key supplies one scope. A conflicting `x-client-uid` fails. The smoke test writes a synthetic dataset, tests SPA routes and the MCP profile through Nginx, and checks that the other client cannot see it. Use [trusted header mode](API.md#access-and-tenancy) only for authenticated server adapters.

## Trust boundaries and limits

- Demo credentials have every role. In shared environments separate author, host, supervisor and reader keys. Keep privileged adapter keys server-side. Authenticate users at your gateway and inject only the roles and client scope they hold. See [frontend hosting](frontend/README.md#host-the-build).
- Only trusted authors should submit schemas and datasets. Store approved data only. References, arguments and results are stored as supplied and may be visible to readers. Restrict access to MongoDB and configure retention and encryption in your infrastructure.
- For tenancy configure [extension headers and key scopes](API.md#access-and-tenancy). Tenant identity must come from an authenticated adapter.
- The prototype supports 500 runs per experiment, 12 MiB per dataset or MCP request, 2 MiB for other JSON requests and 12 MiB per stored dataset or experiment including metadata. Split large experiments. Internal model context limits may be smaller. The internal scheduler processes requests serially per service instance.
- External supervision and result revisions use the API, CLI or MCP. The service has no production connector, live tool dispatcher or automatic prompt deployment.

## License

[Apache 2.0](LICENSE)
