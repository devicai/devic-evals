import { randomUUID } from 'node:crypto';
import { setTimeout as delay } from 'node:timers/promises';

// The original host retains the model loop, permissions, memory and pricing.
// This adapter has no access to the production tool dispatcher.
export function createHost({
  baseUrl,
  apiKey,
  headers = {},
  experimentId,
  runId,
  timeoutMs = 120000,
}) {
  const root =
    baseUrl.replace(/\/$/, '') +
    '/experiments/' +
    encodeURIComponent(experimentId) +
    '/runs/' +
    encodeURIComponent(runId);
  // Bind one adapter per run. A failed reservation must never fall back to an unbound turn.
  const hostKey = randomUUID();
  let reservation;
  async function send(path, body, signal) {
    const res = await fetch(root + path, {
      method: body ? 'POST' : 'GET',
      signal,
      redirect: 'error',
      headers: {
        ...headers,
        ...(reservation ? { 'x-evals-host': hostKey } : {}),
        'content-type': 'application/json',
        ...(apiKey ? { 'x-api-key': apiKey } : {}),
      },
      body: body ? JSON.stringify(body) : undefined,
    });
    if (!res.ok) throw new Error('Evaluation request failed: ' + res.status);
    return res.json();
  }
  return {
    input: () => send('/input', undefined, AbortSignal.timeout(timeoutMs)),
    async start(binding) {
      if (reservation) throw Error('Run reservation already attempted');
      reservation = 'starting';
      const result = await send('/start', binding, AbortSignal.timeout(timeoutMs));
      if (result?.started !== true) throw Error('Invalid run reservation');
      reservation = 'started';
      return result;
    },
    async exchange(turn) {
      if (reservation && reservation !== 'started') throw Error('Run reservation failed');
      const signal = AbortSignal.timeout(timeoutMs);
      await send('/turns', turn, signal);
      for (;;) {
        const { ready, replies } = await send(
          '/turns/' + encodeURIComponent(turn.id) + '/output',
          undefined,
          signal,
        );
        if (ready) {
          if (
            !Array.isArray(replies) ||
            replies.length !== turn.calls.length ||
            replies.some((r, i) => r.id !== turn.calls[i].id || !Object.hasOwn(r, 'output'))
          )
            throw new Error('Invalid simulation reply');
          return replies;
        }
        await delay(250, undefined, { signal });
      }
    },
  };
}
