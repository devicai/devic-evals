import { variantSchema } from './context-variants';
import { z } from 'zod/v4';

export const effort = z.enum([
  'inherit',
  'none',
  'minimal',
  'low',
  'medium',
  'high',
  'xhigh',
  'max',
]);
const name = z
  .string()
  .max(256)
  .refine((value) => !!value.trim());
export const setupSchema = z.strictObject({
  contextVariant: variantSchema.optional(),
  baseModel: name.optional(),
  baseReasoningEffort: name.nullable().optional(),
  reasoningEffort: name.nullable(),
  systemPrompt: z.string(),
  fixedTools: z
    .array(
      z.strictObject({
        name,
        description: z.string().optional(),
        inputSchema: z.record(z.string(), z.unknown()).optional(),
      }),
    )
    .refine((tools) => new Set(tools.map((tool) => tool.name)).size === tools.length),
});
export type AgentSetup = z.infer<typeof setupSchema>;

// Ordered host-supplied exchanges between the case input and inference one.
// Never reconstruct this history from evidence the supervisor could inspect.
const source = z.enum(['synthetic', 'recorded', 'unknown']);
export const initialContextSchema = z.array(
  z.union([
    z.strictObject({
      source,
      role: z.enum(['user', 'assistant', 'developer', 'system']),
      text: z.string(),
    }),
    z.strictObject({
      source,
      role: z.literal('tool'),
      tool: name,
      args: z.json(),
      output: z.json(),
    }),
  ]),
);
export type InitialContext = z.infer<typeof initialContextSchema>;
