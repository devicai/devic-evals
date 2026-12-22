import { BadRequestException } from '@nestjs/common';
import { createHash } from 'node:crypto';
import { z } from 'zod/v4';

const name = z
  .string()
  .min(1)
  .max(256)
  .refine((v) => !!v.trim());
export const inputSource = z.discriminatedUnion('kind', [
  z.strictObject({
    kind: z.literal('reference'),
    referenceId: name,
    sha256: z
      .string()
      .regex(/^[0-9a-f]{64}$/)
      .optional(),
  }),
  z.strictObject({ kind: z.literal('synthetic'), generator: name.optional() }),
]);
export type InputSource = z.infer<typeof inputSource>;
export const inputPreview = z
  .string()
  .min(1)
  .max(32000)
  .refine((v) => !!v.trim());

export const caseBrief = {
  title: name.optional(),
  expectations: z
    .array(z.strictObject({ id: name, text: inputPreview }))
    .refine((items) => new Set(items.map(({ id }) => id)).size === items.length)
    .optional(),
};

export function checkInitialInput(
  item: Record<string, unknown>,
  ids: string[],
  recorded: Map<string, string>,
) {
  if (!z.object(caseBrief).safeParse(item).success)
    throw new BadRequestException(
      'Invalid case title or expectations. Use unique IDs and non-empty text.',
    );
  if (item.inputPreview !== undefined && !inputPreview.safeParse(item.inputPreview).success)
    throw new BadRequestException('Expected a non-empty input preview of at most 32000 characters');
  // Historical datasets do not tell us who supplied the first message.
  if (item.inputSource === undefined) return;
  const parsed = inputSource.safeParse(item.inputSource);
  if (!parsed.success) throw new BadRequestException('Invalid input source');
  const source = parsed.data;
  if (source.kind === 'synthetic') return;
  if (!ids.includes(source.referenceId))
    throw new BadRequestException('Input reference must be authorized for this case');
  const serialized = JSON.stringify(item.input);
  const digest = createHash('sha256')
    .update(typeof item.input === 'string' ? item.input : serialized)
    .digest('hex');
  if (source.sha256 && source.sha256 !== digest)
    throw new BadRequestException('Input does not match the recorded SHA-256');
  const previous = recorded.get(source.referenceId);
  if (previous !== undefined && previous !== serialized)
    throw new BadRequestException(
      'Different initial inputs for the same reference. Mark variations synthetic.',
    );
  recorded.set(source.referenceId, serialized);
}
