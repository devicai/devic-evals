import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { HttpCatalogProvider } from './catalog';

test('a remote ranker sees only the scoped compact index and cannot invent capabilities', async () => {
  const credentials: unknown[] = [];
  const bodies: unknown[] = [];
  const server = createServer(async (req, res) => {
    let raw = '';
    for await (const chunk of req) raw += chunk;
    credentials.push([req.headers.authorization, req.headers['x-api-key']]);
    bodies.push(JSON.parse(raw));
    res.end(
      JSON.stringify({
        data: { names: bodies.length === 1 ? ['lookup', 'lookup'] : ['invented'] },
      }),
    );
  });
  await new Promise<void>((ok) => server.listen(0, '127.0.0.1', ok));
  try {
    const config = {
      endpoint: 'http://127.0.0.1:' + (server.address() as AddressInfo).port,
      apiKey: 'fixture',
    };
    const provider = new HttpCatalogProvider(config);
    const scope = { clientUID: 'test' };
    const c = {
      id: 'frozen',
      name: 'test',
      version: '1',
      createdAt: '',
      initiallyLoaded: [],
      tools: [{ name: 'lookup', description: 'Find', inputSchema: { hidden: true } }],
    };
    expect(await provider.rank(c, 'find', scope)).toEqual(['lookup']);
    expect(bodies[0]).toEqual({
      catalogId: 'frozen',
      scope,
      query: 'find',
      tools: [{ name: 'lookup', description: 'Find' }],
    });
    const gateway = new HttpCatalogProvider({ ...config, auth: 'bearer' });
    await expect(gateway.rank(c, 'find', scope)).rejects.toThrow('Catalog provider');
    expect(credentials).toEqual([
      [undefined, 'fixture'],
      ['Bearer fixture', undefined],
    ]);
  } finally {
    server.close();
  }
});
