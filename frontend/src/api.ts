/** Client for the evaluation protocol. See API.md in the repo root. */

import { createKeyStore } from './lib/keyStore';

export type Json = Record<string, unknown>;

export type ExperimentStatus =
  'running' | 'grading' | 'completed' | 'review_required' | 'cancelled';
export type RunStatus = 'ready' | 'waiting' | 'grading' | 'completed' | 'cancelled';
export type Verdict = 'pass' | 'review' | 'fail';

export interface Grouped {
  projectId?: string;
  archivedAt?: string;
}
export interface Goals {
  maxTotalCostUsd?: number;
  minPassRate?: number;
  maxMeanMessageLatencyMs?: number;
  maxMeanRunDurationMs?: number;
  maxMeanTokensPerRun?: number;
}
export interface GoalReport {
  status: 'met' | 'unknown' | 'pending' | 'cancelled' | 'missed';
  checks: {
    metric: keyof Goals;
    target: number;
    actual: number | null;
    op: string;
    passed: boolean | null;
  }[];
}
export interface ProjectInput {
  name: string;
  target?: { kind: string; target: string };
  goals?: Goals;
}
export interface Project extends ProjectInput {
  id: string;
  createdAt: string;
  archivedAt?: string;
}
export type Collection = 'datasets' | 'projects' | 'experiments';
export interface ContextVariant {
  id: string;
  compaction?:
    | { enabled: false }
    | {
        enabled: true;
        triggerTokens: number;
        keepRecentTurns?: number;
        keepRecentTokens?: number;
        unit?: 'user' | 'exchange';
        model?: string;
        provider?: string;
        prompt?: string;
        outputFormat?: 'json' | 'markdown' | 'text';
        maxCheckpointTokens?: number;
        preserveFacts?: boolean;
      };
  offload?:
    | { enabled: false }
    | {
        enabled: true;
        keepTurns: number;
        unit?: 'user' | 'exchange';
        keepUserMessages?: boolean;
        replacement: 'summary' | 'template' | 'omit';
        template?: string;
      };
}
export interface ContextReport {
  beforeTokens: number;
  afterTokens: number;
  offloadedMessages: number;
  injectedPreview?: string;
  skip?: string;
  compaction?: {
    status: 'applied' | 'degraded' | 'failed';
    model?: string;
    passes?: number;
    preview?: string;
    usage?: Usage;
  };
}
export interface ExperimentSummary extends Grouped {
  contextVariants?: ContextVariant[];
  id: string;
  name: string;
  mode: 'external' | 'internal';
  status: ExperimentStatus;
  createdAt: string;
  models: string[];
  reasoningEfforts?: string[];
  datasetId: string;
}

export interface Usage {
  inputTokens: number;
  cachedTokens: number;
  outputTokens: number;
  costUsd: number;
  latencyMs: number;
}

export interface Reply {
  id: string;
  output: unknown;
  evidence?: string[];
  assessment?: Json;
}

export interface Decision {
  verdict: Verdict;
  observation: string;
  replies: Reply[];
  patch?: Json;
}

export interface Discovery {
  kind: 'search' | 'load' | 'remove';
  names: string[];
  source: 'native' | 'recomputed' | 'recorded';
}
export interface Turn {
  contextReport?: ContextReport;
  inferenceUsage?: Usage;
  catalogId?: string;
  visibleTools?: string[];
  id: string;
  seq: number;
  text: string;
  calls: { id: string; tool: string; args: unknown; control?: Discovery & { output: unknown } }[];
  final: boolean;
  usage?: Usage;
  decision?: Decision;
}

export interface AgentSetup {
  baseModel?: string;
  baseReasoningEffort?: string | null;
  reasoningEffort: string | null;
  systemPrompt: string;
  fixedTools: { name: string; description?: string; inputSchema?: Json }[];
}

export interface Run {
  contextVariantId?: string;
  archivedAt?: string;
  reasoningEffort?: string;
  host?: {
    setupId?: string;
    contextRecoveredAt?: string;
    initialContext?: Array<
      { source: 'synthetic' | 'recorded' | 'unknown' } & (
        | { role: 'system' | 'developer' | 'assistant' | 'user'; text: string }
        | { role: 'tool'; tool: string; args: unknown; output: unknown }
      )
    >;
    model: string;
    provider: string;
    kind: string;
    target: string;
    startedAt: string;
  };
  toolCount?: number;
  id: string;
  caseId: string;
  model: string;
  repetition: number;
  status: RunStatus;
  turns: Turn[];
  state: Json;
}

export interface ResultVersion {
  scope: string;
  version: number;
  value: Json;
  author: string;
  createdAt: string;
  reason: string;
}

export interface Criterion {
  contextVariantId?: string;
  reasoningEffort?: string;
  name: string;
  metric: string;
  op: string;
  value: number;
  severity?: 'warn' | 'block';
  model?: string;
  caseId?: string;
  path?: string;
}

export interface ModelMetrics {
  contextVariantId?: string;
  compactions?: number;
  offloadTurns?: number;
  reasoningEffort?: string;
  model: string;
  runs: number;
  passRate: number;
  costUsd: number | null;
  tokens: number | null;
  cachedTokens: number | null;
  latencyP95Ms: number | null;
}

export interface Balance {
  metrics: ModelMetrics[];
  checks: (Criterion & { actual: number | null; passed: boolean })[];
  approved: boolean | null;
}

interface Meter {
  tokens: number | null;
  cached: number | null;
  costUsd: number | null;
}
export interface Billing {
  executor: Meter;
  supervisor: Meter;
  combined: Meter;
}

export interface ExperimentInput {
  contextVariants?: ContextVariant[];
  projectId?: string;
  goals?: Goals;
  catalog?: {
    name: string;
    version: string;
    mode: 'dynamic' | 'replay';
    tools: CatalogTool[];
    initiallyLoaded: string[];
    target?: { kind: string; target: string };
  };
  toolSubsets?: { caseId: string; model?: string; repetition?: number; tools: string[] }[];
  name: string;
  datasetId: string;
  mode: 'external' | 'internal';
  models: string[];
  reasoningEfforts?: string[];
  repetitions: number;
  runSchema: Json;
  experimentSchema: Json;
  criteria: Criterion[];
  instructions?: string;
}

export interface Experiment extends ExperimentSummary {
  goals?: Goals;
  goalReport?: GoalReport;
  agentSetups?: Record<string, AgentSetup>;
  catalog?: { id: string; mode: 'dynamic' | 'replay' };
  catalogTarget?: { kind: string; target: string };
  billing?: Billing & { runs: Record<string, Billing> };
  runs: Run[];
  runSchema: Json;
  experimentSchema: Json;
  criteria: Criterion[];
  instructions?: string;
  results: ResultVersion[];
  /** Null until the service has closed the experiment. */
  balance: Balance | null;
  /** Internal supervision stops after three consecutive failures. */
  failures?: number;
  internalError?: string;
}

export interface DatasetSummary extends Grouped {
  id: string;
  name: string;
  createdAt: string;
  cases: number;
  references: number;
}

export type InputSource =
  | { kind: 'reference'; referenceId: string; sha256?: string }
  | { kind: 'synthetic'; generator?: string };

export interface DatasetInput {
  projectId?: string;
  name: string;
  cases: {
    id: string;
    input: unknown;
    inputSource?: InputSource;
    inputPreview?: string;
    title?: string;
    expectations?: { id: string; text: string }[];
    plan: unknown;
    referenceIds: string[];
  }[];
  references: {
    id: string;
    systemPrompt?: string;
    availableTools?: { name: string; description?: string; inputSchema?: Json }[];
    steps: { tool: string; args: unknown; output: unknown; control?: Discovery }[];
  }[];
}

export interface Dataset extends DatasetInput, Grouped {
  id: string;
  createdAt: string;
}

export interface McpTool {
  name: string;
  description: string;
  write: boolean;
}

export interface McpProfileInput {
  name: string;
  description?: string;
  allowedTools: string[];
  readOnly: boolean;
}

export interface McpProfile extends McpProfileInput {
  id: string;
  createdAt: string;
  updatedAt: string;
}

export interface Session {
  roles: string[];
  scope: Record<string, string>;
  mcpEnabled: boolean;
  /** Whether the service asks for an API key. */
  authenticated: boolean;
  internalEnabled?: boolean;
  /** The server that hosts this page only lets reads through. */
  readOnlyProxy: boolean;
}

export interface Page<T> {
  data: T[];
  pagination: {
    total: number;
    offset: number;
    limit: number;
    hasMore: boolean;
  };
}

export const API_BASE = '/api/v1';
const TIMEOUT_MS = 30_000;
// A hosted view uses the host session and never accesses standalone key storage.
let store: ReturnType<typeof createKeyStore> | undefined;
const keys = () => (store ??= createKeyStore(sessionStorage, localStorage));
export const apiKey = {
  get: () => keys().get(),
  set: (value: string, remember?: boolean) => keys().set(value, remember),
  remembered: () => keys().remembered(),
  refresh: () => keys().refresh(),
};

export class ApiError extends Error {
  /** HTTP status, or 0 when there was no usable answer. */
  readonly status: number;

  constructor(message: string, status = 0) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
  }

  /** A write without a clear answer may have been applied. */
  get uncertain() {
    return this.status === 0 || this.status >= 500;
  }
}

function explain(status: number, body: unknown) {
  if (status === 401) return 'The API key is missing or is not valid.';
  const message = (body as { message?: string | string[] } | undefined)?.message;
  const detail = Array.isArray(message) ? message.join('; ') : message;
  if (status === 403 && detail === 'MCP-only key') {
    return 'This API key only works with MCP. Use another one in this page.';
  }
  // Nest answers "Forbidden" when a role is missing, which says nothing useful.
  if (status === 403 && (!detail || /^forbidden/i.test(detail))) {
    return 'Your API key does not have permission for this.';
  }
  if (status === 413 && !detail) return 'The content is too large.';
  return detail || `The service answered with HTTP ${status}.`;
}

export interface Options {
  method?: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
  body?: unknown;
  headers?: Record<string, string>;
  signal?: AbortSignal;
}

export type Transport = (path: string, options: Options) => Promise<unknown>;
let hosted: Transport | undefined;
const detached: Transport = async () => {
  throw new ApiError('The host session ended.');
};

// One evaluation workspace per browser application. Cancel pending operations
// when the host changes accounts, and never fall back to the standalone API.
export function attachTransport(request: Transport) {
  if (hosted && hosted !== detached) throw new Error('An evaluation workspace is already mounted');
  const controller = new AbortController();
  hosted = async (path, options) => {
    const signal = options.signal
      ? AbortSignal.any([options.signal, controller.signal])
      : controller.signal;
    const value = await request(path, { ...options, signal });
    signal.throwIfAborted();
    return value;
  };
  return () => {
    hosted = detached;
    controller.abort();
  };
}

async function send(path: string, options: Options = {}) {
  if (hosted) {
    try {
      return { data: await hosted(path, options), headers: new Headers() };
    } catch (error) {
      if (error instanceof ApiError) throw error;
      const response = (error as { response?: { status: number; data: unknown } })?.response;
      const status = response?.status || 0;
      throw new ApiError(
        status === 401
          ? 'Sign in again to continue.'
          : status === 403
            ? 'Access denied.'
            : status
              ? explain(status, response.data)
              : 'Could not reach the host.',
        status,
      );
    }
  }
  const { method = 'GET', body, headers, signal } = options;
  const key = apiKey.get();
  const timeout = AbortSignal.timeout(path === '/inputs/generate' ? 65000 : TIMEOUT_MS);
  let response: Response;
  let text: string;
  try {
    response = await fetch(API_BASE + path, {
      method,
      headers: {
        accept: 'application/json',
        ...(key ? { 'x-api-key': key } : {}),
        ...(body === undefined ? {} : { 'content-type': 'application/json' }),
        ...headers,
      },
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
    });
    text = await response.text();
  } catch (error) {
    throw new ApiError(
      (error as Error)?.name === 'TimeoutError'
        ? 'The evaluation service did not answer in time.'
        : 'The evaluation service is not reachable.',
    );
  }
  let parsed: unknown;
  let isJson = true;
  try {
    parsed = text ? JSON.parse(text) : undefined;
  } catch {
    isJson = false;
  }
  if (!response.ok) {
    throw new ApiError(explain(response.status, parsed), response.status);
  }
  if (!isJson) {
    throw new ApiError('The service answered with something that is not JSON.');
  }
  return { data: parsed, headers: response.headers };
}

async function read<T>(path: string, signal: AbortSignal): Promise<T> {
  const { data } = await send(path, { signal });
  if (data === undefined || data === null) {
    throw new ApiError('The service sent an empty answer.');
  }
  return data as T;
}

const write = async <T>(path: string, options: Options) => (await send(path, options)).data as T;

const id = encodeURIComponent;

export async function getSession(signal: AbortSignal, candidate?: string): Promise<Session> {
  const { data, headers } = await send('/session', {
    signal,
    headers: candidate ? { 'x-api-key': candidate } : undefined,
  });
  const session = data as Omit<Session, 'readOnlyProxy'> | undefined;
  if (!Array.isArray(session?.roles)) {
    throw new ApiError('The service did not describe this session.');
  }
  return {
    ...session,
    scope: session.scope ?? {},
    readOnlyProxy: headers.get('x-evals-read-only') === 'true',
  };
}

export const listProjects = async (signal: AbortSignal, includeArchived = false) => {
  const all: Project[] = [];
  for (;;) {
    const page = await read<Page<Project>>(
      '/projects?limit=100&offset=' + all.length + '&includeArchived=' + includeArchived,
      signal,
    );
    all.push(...page.data);
    if (!page.pagination.hasMore || !page.data.length) return all;
  }
};
export const createProject = (body: ProjectInput) =>
  write<Project>('/projects', { method: 'POST', body });
export const setGoals = (projectId: string, body: Goals) =>
  write<Project>('/projects/' + id(projectId) + '/goals', { method: 'PUT', body });
export const setArchived = (
  kind: Collection | 'runs',
  entityId: string,
  archived: boolean,
  experimentId?: string,
) => write('/archive', { method: 'POST', body: { kind, id: entityId, archived, experimentId } });
export const assignProject = (
  kind: 'datasets' | 'experiments',
  entityId: string,
  projectId: string | null,
) => write('/membership', { method: 'POST', body: { kind, id: entityId, projectId } });
const filters = (archived: boolean, projectId?: string) =>
  (archived ? '&includeArchived=true' : '') + (projectId ? '&projectId=' + id(projectId) : '');
export const listExperiments = (
  limit: number,
  offset: number,
  signal: AbortSignal,
  archived = false,
  projectId?: string,
) =>
  read<Page<ExperimentSummary>>(
    `/experiments?limit=${limit}&offset=${offset}${filters(archived, projectId)}`,
    signal,
  );

export const getExperiment = (experimentId: string, signal: AbortSignal) =>
  read<Experiment>(`/experiments/${id(experimentId)}`, signal);

/** The same token and content always give the same experiment. */
export const createExperiment = (body: ExperimentInput, token: string) =>
  write<Experiment>('/experiments', {
    method: 'POST',
    body,
    headers: { 'idempotency-key': token },
  });

export const cancelExperiment = (experimentId: string) =>
  write<{ status: ExperimentStatus }>(`/experiments/${id(experimentId)}/cancel`, {
    method: 'POST',
  });

export const retryExperiment = (experimentId: string) =>
  write<{ status: ExperimentStatus }>(`/experiments/${id(experimentId)}/retry`, {
    method: 'POST',
  });

export const listDatasets = (
  limit: number,
  offset: number,
  signal: AbortSignal,
  archived = false,
  projectId?: string,
) =>
  read<Page<DatasetSummary>>(
    `/datasets?limit=${limit}&offset=${offset}${filters(archived, projectId)}`,
    signal,
  );

export const getDataset = (datasetId: string, signal: AbortSignal) =>
  read<Dataset>(`/datasets/${id(datasetId)}`, signal);

export const createDataset = (body: DatasetInput) =>
  write<Dataset>('/datasets', { method: 'POST', body });

export const listMcpTools = (signal: AbortSignal) =>
  read<McpTool[]>('/mcp-profiles/available-tools', signal);

export const listMcpProfiles = (signal: AbortSignal) => read<McpProfile[]>('/mcp-profiles', signal);

export const createMcpProfile = (body: McpProfileInput) =>
  write<McpProfile>('/mcp-profiles', { method: 'POST', body });

export const updateMcpProfile = (profileId: string, body: Partial<McpProfileInput>) =>
  write<McpProfile>(`/mcp-profiles/${id(profileId)}`, { method: 'PATCH', body });

export const deleteMcpProfile = (profileId: string) =>
  write<void>(`/mcp-profiles/${id(profileId)}`, { method: 'DELETE' });

export interface CatalogSummary {
  id: string;
  name: string;
  version: string;
  totalTools: number;
  provider: string;
  initiallyLoaded?: string[];
  groups?: string[];
}
export type CatalogTool = {
  name: string;
  description?: string;
  group?: string;
  inputSchema?: Json;
};
export const queryCatalog = <T>(experimentId: string, body: unknown, signal: AbortSignal) =>
  write<T>(`/experiments/${id(experimentId)}/catalog/query`, { method: 'POST', body, signal });

export const generateInput = (instructions: string) =>
  write<{ input: unknown; inputSource: InputSource }>('/inputs/generate', {
    method: 'POST',
    body: { instructions },
  });
