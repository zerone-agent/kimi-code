import { computed } from 'vue';
import type { QueuedPromptView } from '@moonshot-ai/app-core/client/types';
import { sessionsStore } from '../stores/sessions';
import { promptStore } from '../stores/prompt';
import { getClientApi } from './api';
import { promptAttachmentToTurnAttachment, queuedContentAttachment } from './attachmentsToContent';

export function useQueuedPrompts() {
  return computed<QueuedPromptView[]>(() => {
    const sid = sessionsStore().activeSessionId;
    if (!sid) return [];
    const api = getClientApi();
    const local = (promptStore().queuedBySession[sid] ?? []).map((q): QueuedPromptView => ({
      id: q.id ?? q.text,
      text: q.text,
      attachmentCount: q.attachments?.length ?? 0,
      attachments: q.attachments?.map((a) => promptAttachmentToTurnAttachment(api, a)),
      editText: q.editText,
      snapshot: q.snapshot,
      editable: true,
    }));
    const mirrored = (promptStore().queueBySession[sid] ?? []).map((input): QueuedPromptView => {
      const attachments = input.content.flatMap((part) => queuedContentAttachment(api, sid, part));
      const displayText = input.clientMetadata?.['display_text'];
      const editText = input.clientMetadata?.['edit_text'];
      return {
        id: input.promptId,
        text: typeof displayText === 'string'
          ? displayText
          : input.content.flatMap((part) => (part.type === 'text' ? [part.text] : [])).join('\n'),
        attachmentCount: attachments.length,
        attachments,
        editText: typeof editText === 'string' ? editText : undefined,
        snapshot: input.clientMetadata?.['kimi_code_composer'],
        editable: input.clientMetadata?.['kimi_code_composer'] !== undefined
          || ((input.skills?.length ?? 0) === 0 && attachments.every((attachment) => attachment.fileId !== undefined)),
      };
    });
    return [...local, ...mirrored];
  });
}
