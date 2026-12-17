// Run only with the local two-client Compose example on a disposable database.
import assert from 'node:assert/strict';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';

const url = new URL('http://127.0.0.1:' + (process.env.FRONTEND_PORT || 5173));
const first = process.env.MODULE_API_KEY;
const second = process.env.SECOND_API_KEY;
assert(first && second && first !== second);
const base = new URL('/api/v1/', url);
const headers = (key) => ({ 'x-api-key': key });

async function request(path, key, status = 200, body, extra = {}) {
  const r = await fetch(new URL(path, base), {
    redirect: 'error',
    signal: AbortSignal.timeout(6000),
    method: body ? 'POST' : 'GET',
    headers: { ...headers(key), ...extra, 'content-type': 'application/json' },
    body: body ? JSON.stringify(body) : undefined,
  });
  assert.equal(r.status, status, path);
  return r.json();
}

for (const path of ['/experiments/new', '/datasets/new', '/mcp', '/settings']) {
  const html = await (await fetch(new URL(path, url))).text();
  assert(html.includes('<title>Devic Evals</title>'));
  const scripts = [...html.matchAll(/<script[^>]*src="([^"]+)"/g)];
  assert(scripts.length > 0);
  for (const [, src] of scripts) {
    const bundle = await (await fetch(new URL(src, url))).text();
    assert(bundle.length > 0 && !bundle.includes(first) && !bundle.includes(second));
  }
}
const a = await request('session', first);
const b = await request('session', second);
assert.equal(a.scope.clientUID, process.env.CLIENT_UID);
assert.equal(b.scope.clientUID, process.env.SECOND_CLIENT_UID);
assert.notEqual(a.scope.clientUID, b.scope.clientUID);
await request('session', first, 403, undefined, { 'x-client-uid': b.scope.clientUID });
const ds = await request('datasets', first, 201, {
  name: 'Synthetic',
  cases: [{ id: 'one', input: 'Example', plan: {}, referenceIds: [] }],
  references: [],
});
await request('datasets/' + ds.id, second, 404);
const profile = await request('mcp-profiles', first, 201, {
  name: 'Example',
  allowedTools: ['list_datasets', 'create_dataset'],
  readOnly: true,
});
await request('mcp-profiles/' + profile.id, second, 404);
const client = new Client({ name: 'compose-check', version: '1' });
try {
  await client.connect(
    new StreamableHTTPClientTransport(new URL('mcp/' + profile.id, base), {
      requestInit: { headers: headers(first) },
    }),
  );
  assert.deepEqual(
    (await client.listTools()).tools.map((t) => t.name),
    ['list_datasets'],
  );
  const response = await client.callTool({ name: 'list_datasets', arguments: {} });
  assert(JSON.parse(response.content[0].text).data.some((row) => row.id === ds.id));
} finally {
  await client.close();
  assert.equal(
    (
      await fetch(new URL('mcp-profiles/' + profile.id, base), {
        method: 'DELETE',
        redirect: 'error',
        headers: headers(first),
      })
    ).status,
    204,
  );
}
console.log('Verified frontend routes, REST, MCP profile and clientUID isolation through nginx.');
