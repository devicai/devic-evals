import { ApiBody, ApiHeader } from '@nestjs/swagger';
import { tools, catalog } from './mcp/tools';
import { permissions } from './evaluations';

// REST and MCP describe the same inputs. REST puts routing fields in paths and headers.
export function Input(action: keyof typeof permissions, nested?: string) {
  const schema = structuredClone(tools.find((t) => t.action === action)!.spec.inputSchema);
  delete schema.$schema;
  const transportFields = new Set([
    'experimentId',
    'runId',
    'eventId',
    'leaseId',
    'scope',
    'idempotencyKey',
  ]);
  if (action === 'archive') transportFields.delete('experimentId');
  for (const field of transportFields) delete schema.properties?.[field];
  schema.required = schema.required?.filter((field) => !transportFields.has(field));
  return ApiBody({ schema: nested ? (schema.properties?.[nested] as object) : schema });
}
export const LeaseHeader = (required = true) =>
  ApiHeader({
    name: 'x-evals-lease',
    required,
    description: 'Lease returned by the external supervision claim.',
  });
export function ProfileBody(patch = false) {
  return ApiBody({
    schema: {
      type: 'object',
      additionalProperties: false,
      required: patch ? [] : ['name', 'allowedTools', 'readOnly'],
      properties: {
        name: { type: 'string', minLength: 1, maxLength: 256 },
        description: { type: 'string', maxLength: 2048 },
        readOnly: { type: 'boolean' },
        allowedTools: {
          type: 'array',
          uniqueItems: true,
          items: { type: 'string', enum: catalog.map((t) => t.name) },
        },
      },
    },
  });
}
