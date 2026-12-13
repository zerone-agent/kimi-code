import { skillIdentity } from '@moonshot-ai/app-core/lib';
import type { MentionItem } from './useMentionMenu';

export function mentionItemKey(item: MentionItem): string {
  if (item.kind === 'browser') return `browser:${item.browser.captureId}`;
  if (item.kind === 'attachment') return `attachment:${item.attachment.entry.attId}`;
  if (item.kind === 'session-group') return 'session-group';
  if (item.kind === 'session') return `session:${item.session.id}`;
  if (item.kind === 'knowledge') return `knowledge:${item.knowledge.source}:${item.knowledge.id}`;
  return item.kind === 'skill' ? `skill:${skillIdentity(item.skill)}` : `${item.kind}:${item.file.path}`;
}
