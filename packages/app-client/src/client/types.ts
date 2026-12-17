
import type { AppAdvisorTaskBinding } from '@moonshot-ai/app-core/api';
import type { ComposerDocumentSnapshot } from '@moonshot-ai/app-composer/model';

export type { GitStatusEntry } from '@moonshot-ai/app-core/api';

export type PromptAttachment = {
  clientId?: string;
  fileId: string;
  kind: 'image' | 'video' | 'file';
  sessionId?: string;
  name?: string;
  mediaType?: string;
  size?: number;
  mediaOrdinal?: number;
};

export type PromptSkillActivation = {
  name: string;
  path?: string;
  args?: string;
};

export interface SideChatTurnError {
  code?: string;
  message?: string;
  statusCode?: number;
  requestId?: string;
  endReason?: string;
}

export interface PromptEnvelope {
  advisorTask?: AppAdvisorTaskBinding;
  text: string;
  snapshot?: ComposerDocumentSnapshot;
  attachments: PromptAttachment[];
  skills: PromptSkillActivation[];
}

export interface PromptEnvelopeContent {
  advisorTask?: AppAdvisorTaskBinding;
  text: string;
  snapshot?: ComposerDocumentSnapshot;
  attachments?: PromptAttachment[];
  skills?: PromptSkillActivation[];
}

export interface QueuedPrompt extends PromptEnvelope {
  id?: string;
  editText?: string;
  enqueuedAt?: number;
}

export type ManagedMembership = 'member' | 'free' | null;

export type { MainView } from '@moonshot-ai/app-core/lib';
export type SidebarArea = 'work' | 'chat';
