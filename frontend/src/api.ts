/** Read-only client for the evaluation protocol. See API.md in the repo root. */

export type Json = Record<string, unknown>;

export type ExperimentStatus =
  | 'running'
  | 'grading'
  | 'completed'
  | 'review_required'
  | 'cancelled';
export type RunStatus =
  | 'ready'
  | 'waiting'
  | 'grading'
  | 'completed'
  | 'cancelled';
export type Verdict = 'pass' | 'review' | 'fail';

export interface ExperimentSummary {
  id: string;
  name: string;
  mode: 'external' | 'internal';
  status: ExperimentStatus;
  createdAt: string;
  models: string[];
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

export interface Turn {
  id: string;
  seq: number;
  text: string;
  calls: { id: string; tool: string; args: unknown }[];
  final: boolean;
  usage?: Usage;
  decision?: Decision;
}

export interface Run {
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
export interface Experiment extends ExperimentSummary {
  billing?: Billing & { runs: Record<string, Billing> };
  runs: Run[];
  runSchema: Json;
  experimentSchema: Json;
  criteria: Criterion[];
  instructions?: string;
  results: ResultVersion[];
  /** Null until the service has closed the experiment. */
  balance: Balance | null;
}

export interface Dataset {
  id: string;
  name: string;
  cases: {
    id: string;
    input: unknown;
    plan: unknown;
    referenceIds: string[];
  }[];
  references: {
    id: string;
    steps: { tool: string; args: unknown; output: unknown }[];
  }[];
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

async function get<T>(path: string, signal: AbortSignal): Promise<T> {
  let response: Response;
  let body: unknown;
  try {
    response = await fetch(API_BASE + path, {
      headers: { accept: 'application/json' },
      signal: AbortSignal.any([signal, AbortSignal.timeout(TIMEOUT_MS)]),
    });
    body = await response.json().catch(() => undefined);
  } catch (error) {
    if ((error as Error)?.name === 'TimeoutError') {
      throw new Error('The evaluation service did not answer in time');
    }
    throw new Error('The evaluation service is not reachable');
  }
  if (!response.ok) {
    const message = (body as { message?: string | string[] } | undefined)
      ?.message;
    const detail = Array.isArray(message) ? message.join('; ') : message;
    throw new Error(detail || `The service answered with HTTP ${response.status}`);
  }
  if (!body || typeof body !== 'object') {
    throw new Error('The service answered with something that is not JSON');
  }
  return body as T;
}

const id = encodeURIComponent;

export const listExperiments = (
  limit: number,
  offset: number,
  signal: AbortSignal,
) =>
  get<Page<ExperimentSummary>>(
    `/experiments?limit=${limit}&offset=${offset}`,
    signal,
  );

export const getExperiment = (experimentId: string, signal: AbortSignal) =>
  get<Experiment>(`/experiments/${id(experimentId)}`, signal);

export const getDataset = (datasetId: string, signal: AbortSignal) =>
  get<Dataset>(`/datasets/${id(datasetId)}`, signal);
