# MCP and connection profiles

Use a Streamable HTTP client at `http://127.0.0.1:3100/api/v1/mcp` or the frontend origin at `http://127.0.0.1:5173/api/v1/mcp`. Enable `mcp.enabled: true` in the server configuration. Each POST authenticates independently. No sticky routing or long-lived MCP session is needed. The evaluation session, its state, leases and results persist in MongoDB.

## Compare context policies

Send [contextVariants](API.md#context-variants) in `create_experiment`.
Use `contextVariantId` to target a criterion, including `compactions`,
`offloadTurns`, `regressions` and `savingsPct`. Inspect the active policy in
`get_run_context` under `agentSetup.contextVariant` and the measurements in
each turn's `contextReport`. Only the execution host transforms the history.

## Reference context

During planning use `generate_input` with `instructions` and optional sanitized `examples` for one model-generated user message. Review the draft before copying `input` and `inputSource` to a case. External supervisors can supply their own synthetic messages. See [input sources](API.md#initial-user-messages).

With `create_dataset`, include each reference's historical `systemPrompt` and
`availableTools` when captured. `get_run_context` returns the case's
`referenceContexts` to the supervisor. Read steps with `search_evidence`
before citing them. See the [reference format](API.md#evidence-and-supervision).

## Tool catalogs

Use `draft_experiment` with `idempotencyKey`, `name` and the
[experiment catalog](API.md#tool-catalogs) to plan before choosing the
dataset. In `create_experiment`, reuse the key and name and pass the
returned experiment ID as `draftId`. Alternatively provide `catalog`
directly at launch. Optional `toolSubsets` limit matching runs by
`caseId`, `model` and `repetition`. Unmatched runs inherit the catalog.

For private planning use `query_catalog` with
`{"experimentId":"…","query":{"op":"search","query":"email","limit":5}}`.
Use `describe` to inspect selected schemas. For supervision include
`leaseId` at the top level and `runId` inside `query` to restrict the
lookup to the current run. Use `turn` for `state` or `replay`, plus
`referenceId` for an original step. Grade controls with `output:null`.

## Connect

1. Open MCP in the frontend and choose a profile or create one as an author. Copy its address, which ends in `/mcp/<profileId>`. Use the default URL to request all tools that the credential allows.
2. Configure a Streamable HTTP connection with the `x-api-key` header from your secret manager. A pinned key resolves its own `clientUID`. See [client isolation](API.md#access-and-tenancy) for trusted adapters. Browser clients with an Origin header must be explicitly permitted by the server's CORS origins.
3. Check `tools/list`. The catalog is filtered by role, selected profile and read-only policy. The same filter runs on `tools/call`. Each call returns serialized JSON as text. Tool failures have `isError` set and return a status and error. The transport uses POST. GET and DELETE return 405.
4. Send only simulated tool outputs to the executor. Keep supervisor credentials, lease IDs, evidence and assessments out of the conversation.

A Node client with the MCP SDK installed can inspect its effective access with the following code.

```js
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js'

const client = new Client({ name: 'review', version: '1' })
const transport = new StreamableHTTPClientTransport(new URL(process.env.EVALS_MCP_URL), {
  requestInit: { headers: { 'x-api-key': process.env.EVALS_API_KEY } }
})
await client.connect(transport)
try {
  console.log((await client.listTools()).tools.map(tool => tool.name))
} finally {
  await client.close()
}
```

## Enforce a profile

A profile URL narrows the available tools on that endpoint. Someone holding an unrestricted key can still use the base endpoint or REST. For a third-party agent use a dedicated key with `mcpProfileId` configured on the server. Create the profile first and insert its ID through the environment.

```yaml
# One item in auth.apiKeys for a deployment with the clientUID extension
- name: external-judge
  key: ${JUDGE_KEY}
  roles: [supervisor]
  scope: { clientUID: "${CLIENT_UID}" }
  mcpProfileId: "${JUDGE_PROFILE_ID}"
```

This key works only on MCP, applies the profile even on the base URL and rejects other profile IDs. Changes apply on the next request. Deleting the bound profile prevents further access. A profile never grants a missing role. An empty allowlist exposes no tools. Read-only mode also excludes evidence searches because they register steps for citation.

## Available operations

| Role | Tools |
|---|---|
| Author or supervisor | `generate_input` (uses the configured model) |
| Author | `create_project`, `set_project_goals`, `set_project`, `set_archived`, `draft_experiment`, `create_dataset`, `create_experiment`, `cancel_experiment`, `retry_supervisor` |
| Author or reader | `list_datasets`, `get_dataset` |
| Any role | `list_experiments` |
| Author, reader or supervisor | `list_projects`, `get_project`, `list_runs`, `query_catalog`, `get_experiment`, `get_results` |
| Host | `get_run_input`, `submit_turn`, `get_turn_output` |
| Supervisor | `claim_experiment`, `renew_lease`, `release_lease`, `next_event`, `get_run_context`, `search_evidence`, `respond_to_event` |
| Supervisor externally, author internally | `revise_result` |

Use `projectId` in dataset and experiment creation or listing. Use `includeArchived: true` in lists to include archived items. Pass `experimentId` to `list_runs`. Launch inherits [project goals](API.md#projects-goals-and-archiving) unless you supply a replacement `goals`. Read `goalReport` with `get_results`.

For setup send the dataset fields directly to `create_dataset`. Add a stable `idempotencyKey` to the [experiment payload](API.md) for `create_experiment`. The host must execute the returned manifest.

For external supervision claim the experiment with `experimentId` and `owner`. Use the returned `leaseId` with that ID when reading pending events, inspecting run context, searching references and responding. Use `runId` for context and evidence. Use `eventId` and `response` for submissions. A response is either a turn decision or `{"value":{...}}` for a grade. Renew the lease before it expires. End by releasing the lease.

## Profile REST API

All paths use the configured API prefix. Authors and readers can inspect profiles. Authors can change them.

| Method | Path | Purpose |
|---|---|---|
| GET | /mcp-profiles/available-tools | List names, descriptions, writeAccess, parameters and full input schemas |
| GET | /mcp-profiles | List profiles for this tenant |
| GET | /mcp-profiles/:id | Read a profile |
| POST | /mcp-profiles | Create a profile |
| PATCH | /mcp-profiles/:id | Update selected fields |
| DELETE | /mcp-profiles/:id | Remove a profile and return 204 |

Example creation body

```json
{
  "name": "Results review",
  "description": "Compare completed runs",
  "readOnly": true,
  "allowedTools": ["list_experiments", "get_experiment", "get_results"]
}
```

The service adds `id`, `createdAt` and `updatedAt`. Profile identities are resolved only within the authenticated tenant.
