import type { Message, UserMessage } from '#/llm/message';

export type RemindMessage = Message;

export interface LoopHostCommand {
  readonly id: string;
  readonly kind: string;
  readonly payload?: unknown;
  readonly createdAt?: string;
}

export type LoopQueuedCommand =
  | { readonly kind: 'prompt'; readonly message: UserMessage }
  | { readonly kind: 'host'; readonly command: LoopHostCommand };

export function queuedCommandId(entry: LoopQueuedCommand): string | undefined {
  return entry.kind === 'prompt' ? entry.message.attributes?.promptId : entry.command.id;
}

export type QueuedItem =
  | { readonly kind: 'normal'; readonly message: UserMessage }
  | { readonly kind: 'notify'; readonly message: UserMessage }
  | { readonly kind: 'remind'; readonly message: RemindMessage };

export interface Inbox {
  commands: LoopQueuedCommand[];
  notify: UserMessage[];
  remind: RemindMessage[];
}

export type TurnTrigger = 'normal' | 'notify' | 'continue';

export type MessageSource = QueuedItem['kind'] | 'llm' | 'tool' | 'partial';
