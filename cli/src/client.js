export const DEFAULT_API_URL = 'http://127.0.0.1:3100/api/v1';

/** Exit codes are part of the CLI contract: 1 API, 2 usage, 3 no usable answer. */
export class CliError extends Error {
  constructor(exitCode, code, message, status) {
    super(message);
    this.exitCode = exitCode;
    this.code = code;
    this.status = status;
  }
}

export const usageError = (message) => new CliError(2, 'usage', message);

function parseExtensionHeaders(raw) {
  if (!raw) return {};
  let value;
  try {
    value = JSON.parse(raw);
  } catch {
    throw usageError('EVALS_EXTENSION_HEADERS must be a JSON object');
  }
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw usageError('EVALS_EXTENSION_HEADERS must be a JSON object');
  }
  const headers = {};
  for (const [name, content] of Object.entries(value)) {
    const key = name.toLowerCase();
    if (typeof content !== 'string') {
      throw usageError('EVALS_EXTENSION_HEADERS values must be strings');
    }
    if (['x-api-key', 'x-evals-lease', 'content-type'].includes(key)) {
      throw usageError(`EVALS_EXTENSION_HEADERS cannot set ${key}`);
    }
    headers[key] = content;
  }
  return headers;
}

export function readConfig(env) {
  const raw = env.EVALS_API_URL || DEFAULT_API_URL;
  let url;
  try {
    url = new URL(raw);
  } catch {
    throw usageError('EVALS_API_URL is not a valid URL');
  }
  if (!['http:', 'https:'].includes(url.protocol)) {
    throw usageError('EVALS_API_URL must use http or https');
  }
  if (url.username || url.password || url.search || url.hash) {
    throw usageError(
      'EVALS_API_URL cannot contain credentials, a query or a fragment',
    );
  }
  return {
    baseUrl: url.href.replace(/\/+$/, ''),
    apiKey: env.EVALS_API_KEY || undefined,
    leaseId: env.EVALS_LEASE_ID || undefined,
    extensionHeaders: parseExtensionHeaders(env.EVALS_EXTENSION_HEADERS),
  };
}

function apiMessage(body, status) {
  const message = body?.message;
  if (Array.isArray(message) && message.length) return message.join('; ');
  if (typeof message === 'string' && message) return message;
  return `The API answered with HTTP ${status}`;
}

export async function request(config, options) {
  const { method = 'GET', path, query, body, lease = true, timeoutMs } = options;
  const headers = { accept: 'application/json', ...config.extensionHeaders };
  if (options.idempotencyKey) headers['idempotency-key'] = options.idempotencyKey;
  if (config.apiKey) headers['x-api-key'] = config.apiKey;
  if (lease === true && !config.leaseId) {
    throw usageError('EVALS_LEASE_ID is required. Run claim first');
  }
  if (lease && config.leaseId) headers['x-evals-lease'] = config.leaseId;
  if (body !== undefined) headers['content-type'] = 'application/json';

  // Identifiers are opaque, so every segment is encoded.
  const url = new URL(
    `${config.baseUrl}/${path.map(encodeURIComponent).join('/')}`,
  );
  for (const [name, value] of Object.entries(query ?? {})) {
    url.searchParams.set(name, String(value));
  }

  let response;
  let text;
  try {
    response = await fetch(url, {
      method,
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
      // A redirect would forward the API key and the lease to another place.
      redirect: 'error',
      signal: AbortSignal.timeout(timeoutMs),
    });
    text = await response.text();
  } catch (error) {
    if (error?.name === 'TimeoutError') {
      throw new CliError(
        3,
        'timeout',
        `No answer after ${timeoutMs / 1000} seconds`,
      );
    }
    const reason = error?.cause?.code ?? error?.cause?.message ?? error?.message;
    throw new CliError(3, 'network', `Could not reach the API: ${reason}`);
  }

  let parsed;
  let isJson = true;
  if (text) {
    try {
      parsed = JSON.parse(text);
    } catch {
      isJson = false;
    }
  }
  if (!response.ok) {
    throw new CliError(
      1,
      'api',
      apiMessage(parsed, response.status),
      response.status,
    );
  }
  if (!isJson) {
    throw new CliError(
      3,
      'invalid_response',
      'The API answered with something that is not JSON. Check EVALS_API_URL',
      response.status,
    );
  }
  return parsed ?? { ok: true };
}
