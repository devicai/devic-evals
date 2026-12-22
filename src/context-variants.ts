import { z } from 'zod/v4';

const positive = z.number().int().positive().max(10000000);
const unit = z.enum(['user', 'exchange']);
const identifier = z.string().regex(/^[A-Za-z0-9][A-Za-z0-9_-]{0,47}$/);
const text = z.string().min(1).max(16000).regex(/\S/);
const off = z.strictObject({ enabled: z.literal(false) });
export const variantSchema = z.strictObject({
  id: identifier,
  promptAppend: text.optional(),
  compaction: z
    .union([
      off,
      z
        .strictObject({
          enabled: z.literal(true),
          triggerTokens: positive,
          keepRecentTurns: positive.optional(),
          keepRecentTokens: positive.optional(),
          unit: unit.optional(),
          model: z.string().min(1).max(256).regex(/\S/).optional(),
          provider: z.string().min(1).max(100).optional(),
          prompt: text.optional(),
          outputFormat: z.enum(['json', 'text', 'markdown']).optional(),
          maxCheckpointTokens: positive.min(400).optional(),
          preserveFacts: z.boolean().optional(),
        })
        .refine((c) => !c.provider || !!c.model, 'A provider requires a model'),
    ])
    .optional(),
  offload: z
    .union([
      off,
      z
        .strictObject({
          enabled: z.literal(true),
          keepTurns: positive,
          unit: unit.optional(),
          keepUserMessages: z.boolean().optional(),
          replacement: z.enum(['summary', 'template', 'omit']),
          template: text.optional(),
        })
        .refine(
          (o) => (o.replacement === 'template') === (o.template !== undefined),
          'Supply template only for template replacement',
        ),
    ])
    .optional(),
});
export type ContextVariant = z.infer<typeof variantSchema>;

export const variantsSchema = z
  .array(variantSchema)
  .min(1)
  .max(32)
  .refine(
    (rows) => new Set(rows.map((r) => r.id)).size === rows.length,
    'Context variant IDs must be unique',
  );
const count = z.number().int().nonnegative();
export const contextReportSchema = z.strictObject({
  beforeTokens: count,
  afterTokens: count,
  offloadedMessages: count,
  injectedPreview: z.string().max(2000).optional(),
  skip: z.string().max(100).optional(),
  compaction: z
    .strictObject({
      status: z.enum(['applied', 'degraded', 'failed']),
      model: z.string().max(256).optional(),
      passes: count.optional(),
      preview: z.string().max(2000).optional(),
      usage: z
        .strictObject({
          inputTokens: count,
          outputTokens: count,
          cachedTokens: count,
          latencyMs: z.number().nonnegative(),
          costUsd: z.number().nonnegative(),
        })
        .optional(),
    })
    .optional(),
});
export type ContextReport = z.infer<typeof contextReportSchema>;
