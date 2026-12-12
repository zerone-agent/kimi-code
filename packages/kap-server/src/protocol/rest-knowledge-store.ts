import { z } from 'zod';

export const knowledgeStoreKindSchema = z.enum(['meetings', 'library', 'references']);

export const knowledgeStoreParamsSchema = z.object({
  kind: knowledgeStoreKindSchema,
});

export const knowledgeStoreReadResponseSchema = z.object({
  data: z.unknown().nullable(),
});

export const knowledgeStoreWriteRequestSchema = z.object({
  value: z.unknown(),
});

export const knowledgeStoreWriteResponseSchema = z.object({
  ok: z.literal(true),
});
