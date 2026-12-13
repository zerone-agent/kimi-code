import type { KnowledgeAsset, MeetingItem } from './knowledgeTypes';
import { contextTextOf, hasMeetingContent } from './meetingLogic';

export function sanitizeReferenceFilename(title: string): string {
  const cleaned = title.replace(/[<>:"/\\|?*\u0000-\u001f]/g, '_').trim() || 'reference';
  return cleaned.slice(0, 80);
}

export function meetingReferenceBody(meeting: MeetingItem): string {
  return contextTextOf(meeting);
}

export function meetingReferenceFile(meeting: MeetingItem): File | null {
  if (!hasMeetingContent(meeting)) return null;
  const body = meetingReferenceBody(meeting);
  return new File([body], `${sanitizeReferenceFilename(meeting.title)}.md`, { type: 'text/markdown' });
}

export function assetReferenceFile(asset: KnowledgeAsset): File {
  const body = `# ${asset.title}\n\nv${asset.version}\n\n${asset.body}`;
  return new File([body], `${sanitizeReferenceFilename(asset.title)}.md`, { type: 'text/markdown' });
}

export function knowledgeAtPrompt(title: string, kind: 'meeting' | 'library'): string {
  if (kind === 'meeting') {
    return `基于会议《${title}》，整理要点和待办，并注明出处。`;
  }
  return `基于共享资料《${title}》，整理要点和待办，并注明出处。`;
}
