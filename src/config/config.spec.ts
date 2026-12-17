import { validateConfig } from './config.loader';
import { ModuleConfig } from './config.types';
import { randomUUID } from 'node:crypto';

function example(): ModuleConfig {
  return {
    server: { port: 3100, basePath: '/api/v1' },
    database: { provider: 'mongodb', uri: 'mongodb://127.0.0.1/test' },
    auth: {
      enabled: true,
      strategy: 'api-key',
      apiKeys: [{ name: 'example', key: randomUUID(), roles: ['reader'] }],
    },
    extensions: {
      properties: [
        {
          name: 'clientUID',
          type: 'string',
          headerName: 'x-client-uid',
          source: 'header',
          required: true,
          index: true,
          entities: '*',
        },
      ],
    },
  };
}

test('tenant access needs a pinned credential or a trusted adapter', () => {
  const cfg = example();
  const key = cfg.auth.apiKeys![0];
  expect(() => validateConfig(cfg)).toThrow('pin clientUID');
  key.trustedScopeHeaders = true;
  validateConfig(cfg);
  key.trustedScopeHeaders = false;
  key.scope = { clientUID: 'company' };
  validateConfig(cfg);
  key.scope = { clientUID: '' };
  expect(() => validateConfig(cfg)).toThrow('invalid pinned scope');
  cfg.auth.enabled = false;
  expect(() => validateConfig(cfg)).toThrow('authentication required');
});

test('reject optional, ambiguous or incorrectly mapped tenant extensions', () => {
  const cfg = example();
  const props = cfg.extensions.properties;
  const valid = props[0];
  for (const invalid of [
    { required: false },
    { headerName: 'x-other' },
    { entities: ['Entry'] },
    { type: 'number' },
  ] as const) {
    props[0] = { ...valid, ...invalid } as typeof valid;
    expect(() => validateConfig(cfg)).toThrow('scope headers');
  }
  props[0] = valid;
  props.push({ ...valid, name: 'company' });
  expect(() => validateConfig(cfg)).toThrow('scope headers');
});
