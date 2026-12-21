import type { Session } from '../../api';

export const CLIENTS = [
  { value: 'claude', label: 'Claude Code' },
  { value: 'codex', label: 'Codex' },
  { value: 'other', label: 'Other clients' },
] as const;
export type Client = (typeof CLIENTS)[number]['value'];

export const mcpUrl = (origin: string, profileId?: string) =>
  `${origin}/api/v1/mcp${profileId ? `/${encodeURIComponent(profileId)}` : ''}`;

/**
 * Configuration to paste in a client. Keys are always a reference to an
 * environment variable, never the key typed in this page. The scope is left out
 * on purpose: it comes from the key, or from a trusted server in between.
 */
export function snippet(
  client: Client,
  url: string,
  { authenticated }: Pick<Session, 'authenticated'>,
) {
  if (client === 'codex') {
    return [
      '[mcp_servers.devic-evals]',
      `url = ${JSON.stringify(url)}`,
      ...(authenticated
        ? ['env_http_headers = { "x-api-key" = "EVALS_API_KEY" }']
        : []),
    ].join('\n');
  }
  if (client === 'claude') {
    return JSON.stringify(
      {
        mcpServers: {
          'devic-evals': {
            type: 'http',
            url,
            ...(authenticated
              ? { headers: { 'x-api-key': '${EVALS_API_KEY}' } }
              : {}),
          },
        },
      },
      null,
      2,
    );
  }
  return [
    'Transport: Streamable HTTP (stateless)',
    `URL: ${url}`,
    ...(authenticated ? ['Header: x-api-key: <your API key>'] : []),
  ].join('\n');
}
