export interface ModuleConfig {
  server: ServerConfig;
  leaseSeconds?: number;
  supervisor?: {
    enabled: boolean;
    endpoint: string;
    model: string;
    apiKey: string;
    usdPerMillion?: { input: number; cached: number; output: number };
  };
  database: DatabaseConfig;
  extensions: ExtensionsConfig;
  auth: AuthConfig;
}

export interface ServerConfig {
  port: number;
  host?: string;
  basePath: string;
  cors?: {
    enabled: boolean;
    origins: string[];
  };
}

export interface DatabaseConfig {
  provider: 'mongodb';
  uri: string;
}

export interface ExtensionsConfig {
  properties: ExtensionProperty[];
}

export interface ExtensionProperty {
  name: string;
  type: 'string' | 'number' | 'boolean' | 'date';
  required: boolean;
  index: boolean;
  entities: string[] | '*';
  source: 'header';
  headerName: string;
}

export interface AuthConfig {
  enabled: boolean;
  strategy: 'api-key' | 'none';
  apiKeys?: Array<{
    name: string;
    key: string;
    roles: string[];
    scope?: Record<string, string>;
  }>;
}
