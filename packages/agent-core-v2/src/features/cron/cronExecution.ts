import type { CronTask } from './cronTask';

export type CronExecutionState = 'queued' | 'handing_off' | 'running' | 'waiting_approval' | 'waiting_result' | 'finished' | 'failed' | 'interrupted' | 'cancelled' | 'needs_review';
export type CronPlanState = 'active' | 'cancelled' | 'one_shot_fired' | 'expired' | 'legacy_ended';
export type CronFailureKind = 'permission' | 'quota' | 'rate_limit' | 'other';
export type CronResultRef =
  | { kind: 'session'; turnId: string }
  | { kind: 'file'; artifactId: string }
  | { kind: 'background'; taskId: string }
  | { kind: 'market'; workspaceId: string; cardId: string; runId: string };

export interface CronExecution {
  executionId: string;
  taskId: string;
  trigger: 'manual' | 'scheduled';
  idempotencyKey: string;
  promptId: string;
  requestedAt: number;
  scheduledAt?: number;
  occurrenceEnd?: number;
  coalescedCount?: number;
  handedOffAt?: number;
  startedAt?: number;
  finishedAt?: number;
  failureKind?: CronFailureKind;
  error?: string;
  state: CronExecutionState;
  turnIds: string[];
  toolCallIds: string[];
  resultRefs: CronResultRef[];
}

export interface CronExecutionModel {
  tasks: Map<string, { task: CronTask; planState: CronPlanState; endedAt?: number }>;
  executions: Map<string, CronExecution>;
  idempotencyKeys: Map<string, string>;
}
