import { readFileSync, existsSync } from 'fs';
import { join } from 'path';
import * as yaml from 'js-yaml';
import { ModuleConfig } from './config.types';

const ENV_VAR_PATTERN = /\$\{([^}:-]+)(?::-(.*?))?\}/g;

/**
 * Resolves ${VAR_NAME} and ${VAR_NAME:-default} patterns in a string.
 */
function resolveEnvVars(value: string): string {
  return value.replace(ENV_VAR_PATTERN, (_, varName: string, defaultValue?: string) => {
    return process.env[varName] ?? defaultValue ?? '';
  });
}

/**
 * Recursively resolves environment variables in all string values of an object.
 */
function resolveEnvVarsDeep(obj: unknown): unknown {
  if (typeof obj === 'string') {
    return resolveEnvVars(obj);
  }
  if (Array.isArray(obj)) {
    return obj.map(resolveEnvVarsDeep);
  }
  if (obj !== null && typeof obj === 'object') {
    const result: Record<string, unknown> = {};
    for (const [key, value] of Object.entries(obj)) {
      result[key] = resolveEnvVarsDeep(value);
    }
    return result;
  }
  return obj;
}

/**
 * Loads and parses config.yml from the project root.
 * Resolves ${ENV_VAR} and ${ENV_VAR:-default} in all string values.
 */
export function loadConfig(configPath?: string): ModuleConfig {
  const path = configPath ?? join(process.cwd(), 'config.yml');

  if (!existsSync(path)) {
    throw new Error(
      `Configuration file not found: ${path}\n` +
        'Copy config.example.yml to config.yml and adjust to your environment.',
    );
  }

  const raw = readFileSync(path, 'utf-8');
  const parsed = yaml.load(raw) as Record<string, unknown>;
  const resolved = resolveEnvVarsDeep(parsed) as ModuleConfig;

  // Apply defaults
  resolved.extensions = resolved.extensions ?? { properties: [] };
  resolved.auth = resolved.auth ?? { enabled: false, strategy: 'none' };

  validateConfig(resolved);
  return resolved;
}

export const CONFIG = Symbol('MODULE_CONFIG');

export function validateConfig(c: ModuleConfig) {
  function ensure(condition: unknown, reason: string) {
    if (!condition) throw new Error('Invalid config: ' + reason);
  }
  ensure(c.database?.provider === 'mongodb' && c.database.uri, 'MongoDB URI required');
  ensure(Number.isInteger(c.leaseSeconds ?? 120) && (c.leaseSeconds ?? 120) >= 1, 'leaseSeconds');
  ensure(c.mcp === undefined || typeof c.mcp?.enabled === 'boolean', 'mcp.enabled must be boolean');
  for (const [name, provider] of Object.entries(c.catalogProviders ?? {})) {
    ensure(name !== 'local' && !!name && !!provider.apiKey, 'Invalid catalog provider');
    ensure(['api-key', 'bearer'].includes(provider.auth ?? 'api-key'), 'Catalog auth');
    const url = new URL(provider.endpoint);
    ensure(
      !url.username &&
        !url.password &&
        (url.protocol === 'https:' ||
          (url.protocol === 'http:' && ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname))),
      'Catalog endpoint must be HTTPS or loopback',
    );
  }
  const headers = new Set<string>();
  const names = new Set<string>();
  for (const ext of c.extensions.properties) {
    ensure(
      /^[a-z][a-zA-Z0-9_]*$/.test(ext.name) &&
        !names.has(ext.name) &&
        ![
          'kind',
          'scope',
          'revision',
          'payload',
          'created',
          'internal',
          'status',
          'retryAfter',
          'constructor',
          'prototype',
          'id',
          'name',
          'description',
          'readOnly',
          'allowedTools',
          'createdAt',
          'updatedAt',
        ].includes(ext.name),
      'reserved or duplicate extension',
    );
    ensure(
      ext.type === 'string' &&
        ext.entities === '*' &&
        ext.source === 'header' &&
        /^x-[a-z0-9-]+$/.test(ext.headerName) &&
        !['x-api-key', 'x-evals-lease'].includes(ext.headerName) &&
        !headers.has(ext.headerName) &&
        (ext.headerName !== 'x-client-uid' || ext.required === true) &&
        (ext.name.toLowerCase() !== 'clientuid' || ext.headerName === 'x-client-uid'),
      'use string scope headers for all entities',
    );
    names.add(ext.name);
    headers.add(ext.headerName);
  }
  if (c.auth.enabled) {
    const keys = c.auth.apiKeys ?? [];
    ensure(
      c.auth.strategy === 'api-key' &&
        keys.length &&
        keys.every(
          (x) =>
            x.key &&
            x.name &&
            x.roles?.length &&
            x.roles.every((r) => ['author', 'host', 'supervisor', 'reader'].includes(r)),
        ),
      'configure service keys and roles',
    );
    ensure(
      new Set(keys.map((k) => k.name)).size === keys.length &&
        new Set(keys.map((k) => k.key)).size === keys.length,
      'duplicate API key or principal',
    );
    for (const k of keys) {
      for (const ext of c.extensions.properties) {
        if (ext.headerName === 'x-client-uid')
          ensure(
            k.trustedScopeHeaders === true || Object.hasOwn(k.scope ?? {}, ext.name),
            'pin clientUID or explicitly trust adapter scope headers',
          );
      }
      if (k.mcpProfileId !== undefined)
        ensure(
          typeof k.mcpProfileId === 'string' && k.mcpProfileId.trim().length > 0,
          'missing MCP profile ID',
        );
      for (const [field, value] of Object.entries(k.scope ?? {}))
        ensure(
          names.has(field) &&
            typeof value === 'string' &&
            value.trim() === value &&
            value.length > 0 &&
            value.length <= 256 &&
            !value.includes(','),
          'invalid pinned scope',
        );
    }
  } else {
    ensure(
      ['127.0.0.1', '::1'].includes(c.server.host ?? '127.0.0.1') &&
        !c.supervisor?.enabled &&
        !c.extensions.properties.length,
      'authentication required for remote, internal inference or scoped service',
    );
  }
  if (c.supervisor?.enabled) {
    const rates = c.supervisor.usdPerMillion;
    if (rates)
      ensure(
        [rates.input, rates.cached, rates.output].every((x) => Number.isFinite(x) && x >= 0),
        'invalid supervisor pricing',
      );
    const endpoint = new URL(c.supervisor.endpoint);
    ensure(
      c.supervisor.apiKey &&
        c.supervisor.model &&
        (endpoint.protocol === 'https:' ||
          ['127.0.0.1', 'localhost', '[::1]'].includes(endpoint.hostname)),
      'supervisor configuration',
    );
  }
}
