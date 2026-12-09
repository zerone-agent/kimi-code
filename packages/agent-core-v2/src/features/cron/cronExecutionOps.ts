import { z } from 'zod';

import { Event2 } from '#/app/event/event2';

const queued = z.object({
  executionId: z.string(), taskId: z.string(), idempotencyKey: z.string(), promptId: z.string(),
  trigger: z.enum(['manual', 'scheduled']), requestedAt: z.number(), scheduledAt: z.number().optional(),
  occurrenceEnd: z.number().optional(), coalescedCount: z.number().int().positive().optional(),
});

const handingOff = z.object({ executionId: z.string(), handedOffAt: z.number() });

const resultRef = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('session'), turnId: z.string() }),
  z.object({ kind: z.literal('file'), artifactId: z.string() }),
  z.object({ kind: z.literal('background'), taskId: z.string() }),
  z.object({ kind: z.literal('market'), workspaceId: z.string(), cardId: z.string(), runId: z.string() }),
]);

const observed = z.object({
  executionId: z.string(), state: z.enum(['running', 'waiting_approval', 'waiting_result']),
  startedAt: z.number().optional(), turnIds: z.array(z.string()).optional(),
  toolCallIds: z.array(z.string()).optional(), resultRefs: z.array(resultRef).optional(),
});

const finished = z.object({
  executionId: z.string(), state: z.enum(['finished', 'failed', 'interrupted', 'cancelled', 'needs_review']),
  finishedAt: z.number(), failureKind: z.enum(['permission', 'quota', 'rate_limit', 'other']).optional(),
  error: z.string().optional(),
});

export class CronExecutionQueued extends Event2<z.infer<typeof queued>> {
  static override readonly type = 'cron.execution_queued';
  static override readonly durable = true;
  static override readonly schema = queued;
}

export class CronExecutionHandingOff extends Event2<z.infer<typeof handingOff>> {
  static override readonly type = 'cron.execution_handing_off';
  static override readonly durable = true;
  static override readonly schema = handingOff;
}

export class CronExecutionObserved extends Event2<z.infer<typeof observed>> {
  static override readonly type = 'cron.execution_observed';
  static override readonly durable = true;
  static override readonly schema = observed;
}

export class CronExecutionFinished extends Event2<z.infer<typeof finished>> {
  static override readonly type = 'cron.execution_finished';
  static override readonly durable = true;
  static override readonly schema = finished;
}

