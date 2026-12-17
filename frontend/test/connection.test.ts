import assert from 'node:assert/strict';
import { test } from 'node:test';
import { mcpUrl, snippet } from '../src/components/mcp/connection.ts';

const open = { authenticated: false };
const closed = { authenticated: true, scope: { tenantId: 'synthetic' } };
const url = mcpUrl('https://evals.example', 'a/b');

test('a profile has its own address', () => {
  assert.equal(mcpUrl('https://evals.example'), 'https://evals.example/api/v1/mcp');
  assert.equal(url, 'https://evals.example/api/v1/mcp/a%2Fb');
});

test('the key is a reference to the environment', () => {
  assert.deepEqual(JSON.parse(snippet('claude', url, closed)).mcpServers, {
    'devic-evals': {
      type: 'http',
      url,
      headers: { 'x-api-key': '${EVALS_API_KEY}' },
    },
  });
  assert.equal(
    snippet('codex', url, closed),
    [
      '[mcp_servers.devic-evals]',
      `url = "${url}"`,
      'env_http_headers = { "x-api-key" = "EVALS_API_KEY" }',
    ].join('\n'),
  );
});

test('the scope is never written in the configuration', () => {
  for (const client of ['claude', 'codex', 'other'] as const) {
    assert.doesNotMatch(snippet(client, url, closed), /synthetic|x-client-uid/);
  }
});

test('an open local service needs no headers', () => {
  for (const client of ['claude', 'codex', 'other'] as const) {
    assert.doesNotMatch(snippet(client, url, open), /header/i);
  }
});
