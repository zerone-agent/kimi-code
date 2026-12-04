import { z } from 'zod';

import type { ServiceContract } from '../types.js';

export const submitCompactInputSchema = z.object({
  agentId: z.string().min(1),
  commandId: z.string().min(1).optional(),
  instruction: z.string().optional(),
});

export const commandSubmitAckSchema = z.object({
  commandId: z.string().min(1),
  acceptedAs: z.enum(['turn', 'steer', 'queue', 'compact']),
});

export const sessionCommandQueueContract = {
  submitCompact: {
    input: z.tuple([submitCompactInputSchema]),
    output: commandSubmitAckSchema,
  },
} satisfies ServiceContract;
