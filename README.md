# Devic Evals

Run an agent in its usual runtime and give it simulated tool responses. An external coding agent or an internal model supervises the experiment, inspects historical examples and assesses each assistant message. The service stores the conversation, isolated simulated state and versioned results in MongoDB.

[API contract](API.md) · [Host adapter](examples/host.mjs) · [CLI](cli/README.md) · [Agent skill](skills/README.md) · [Experiment viewer](frontend/README.md)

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

To inspect the experiment, run `cd frontend && yarn install --frozen-lockfile && yarn dev` with the same environment. Open [the viewer](http://127.0.0.1:5173). Stop the services with `docker compose down` from the root. The database volume persists.

To supervise manually, run `node examples/demo.mjs` instead of the smoke test. Give the printed experiment ID to an agent with the [supervisor skill](skills/devic-evals-supervisor/SKILL.md) and the CLI environment. The demo host waits up to five minutes per assistant message. The supervisor must finish both grades after the host exits.

## How to integrate a host

1. Have an authoring agent inspect authorized historical executions in the source system. Record coverage, gaps, replay suitability, input, prompt, tools, event dependencies, expectations and relevant reference IDs in each case. The agent determines evidence sufficiency. The API checks that references exist.
2. Freeze the dataset, then launch an experiment. Supply model IDs, repetitions, JSON Schemas for both kinds of result and [acceptance criteria](API.md#comparison-rules). Launch returns a manifest with one run per case, model and repetition.
3. Tag executions in your host with the experiment and run IDs. Keep its inference loop, settings, permissions and metering. Bind the [HTTP adapter](examples/host.mjs) at the tool dispatch boundary **before any side effect**. Call `input()` and submit every assistant message using `exchange(turn)`, including text-only messages and the final turn. Only simulated outputs go back into the conversation. Stop or retry the same turn on errors. Never fall back to live tools.
4. An external supervisor can resume from each run's history, read evidence and supply judgments via the CLI. The internal supervisor reconstructs that context for each model call. The viewer shows decisions, simulated replies, costs, results and revision history. Use the result schemas to request evidence-backed recommendations for prompts and tools.

The service runs independently of Devic. This repository contains the host adapter and a scripted host. Connecting an actual runtime, selecting its model and isolating non-tool side effects such as notifications, memory or webhooks are responsibilities of the integrator.

## Local development

Use Node 24, Yarn Classic and MongoDB on localhost. Copy `config.example.yml` to `config.yml`, then run `yarn install --frozen-lockfile`, `yarn build` and `yarn start:prod`. The standalone configuration listens on loopback with authentication disabled. Export `DATABASE_URI` to change the database. The API index is at [Swagger](http://127.0.0.1:3100/api/v1/docs). See [contributing](CONTRIBUTING.md) for checks.

For internal supervision enable both `auth.enabled` and `supervisor.enabled` in your local config. Export `MODULE_API_KEY`, `EVALS_CHAT_ENDPOINT` (full HTTPS chat completions URL), `EVALS_MODEL` and `EVALS_MODEL_API_KEY`. Set `EVALS_API_KEY` to the local module key for the demo. Run `node examples/demo.mjs --internal`. This sends experiment content to the configured provider and can incur charges. Use an approved provider that supports JSON object responses. Compose uses a separate configuration with internal inference disabled.

## Trust boundaries and limits

- Demo credentials have every role. In shared environments separate author, host, supervisor and reader keys. Keep service keys server-side, authenticate human viewers and expose only a GET proxy for the UI. See [frontend hosting](frontend/README.md#host-the-build).
- Only trusted authors should submit schemas and datasets. Store approved data only. References, arguments and results are stored as supplied and may be visible to readers. Restrict access to MongoDB and configure retention and encryption in your infrastructure.
- For tenancy configure [extension headers and key scopes](API.md#access-and-tenancy). Tenant identity must come from an authenticated adapter.
- The prototype supports 500 runs per experiment, 2 MiB per JSON request and a 12 MiB stored snapshot per dataset or experiment. Split large experiments. Internal model context limits may be smaller. The internal scheduler processes requests serially per service instance.
- The UI is read-only. External supervision and revisions use the API or CLI. The service has no production connector, live tool dispatcher or automatic prompt deployment.

## License

[Apache 2.0](LICENSE)
