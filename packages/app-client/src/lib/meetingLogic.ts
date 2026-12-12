import { newId, nowIso } from './knowledgeAsset';
import type {
  MeetingAction,
  MeetingItem,
  MeetingSegment,
  MeetingsState,
  MeetingServiceState,
} from './knowledgeTypes';

export const defaultMeetingServiceUrl = 'https://meeting-recorder.zerone.life/meeting-service/';

export function displayDate(value: unknown): string {
  if (typeof value !== 'number' && typeof value !== 'string') return '时间待确认';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '时间待确认';
  return new Intl.DateTimeFormat('zh-CN', {
    dateStyle: 'short',
    timeStyle: 'short',
    timeZone: 'Asia/Shanghai',
  }).format(date);
}

export function transcriptOf(item: MeetingItem): string {
  if (item.originalText) return item.originalText;
  return item.segments
    .map((segment) => `[${segment.time ?? ''}] ${segment.speaker ?? '未知发言人'}\n${segment.text}`)
    .join('\n\n');
}

export function actionsOf(item: MeetingItem): MeetingAction[] {
  const source = item.minutes || transcriptOf(item);
  return source
    .split(/\r?\n/)
    .filter((line) => line.trim()
      && !/^\s*\|/.test(line)
      && !/^\s*#*\s*(行动项|待办事项|待办)\s*$/.test(line)
      && /负责|截止|跟进|待办|行动项/.test(line))
    .slice(0, 30)
    .map((text) => ({ text, owner: '原文未结构化', due: '以原文为准' }));
}

export function serviceLabel(phase: string): string {
  const labels: Record<string, string> = {
    idle: '未连接',
    connecting: '正在连接',
    syncing: '正在获取纪要',
    connected: '自动同步已开启',
    error: '同步失败',
    paused: '已暂停同步',
  };
  return labels[phase] ?? '未连接';
}

export function provenanceOf(item: MeetingItem): string {
  if (item.kind === 'server') return '会议服务';
  if (item.sourceFileName) return '文件导入';
  return '文字导入';
}

export function contextTextOf(item: MeetingItem): string {
  return `${item.title}\n${item.date}\n\n${item.minutes || transcriptOf(item)}`;
}

export function formatSeconds(seconds: number): string {
  const total = Math.floor(seconds);
  const hours = Math.floor(total / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  const rest = total % 60;
  const pad = (value: number): string => String(value).padStart(2, '0');
  return `${hours ? `${pad(hours)}:` : ''}${pad(minutes)}:${pad(rest)}`;
}

export function transcriptText(result: {
  transcript?: { segments?: readonly MeetingSegment[] } | null;
}): string {
  const segments = result.transcript?.segments ?? [];
  return segments.map((segment) => {
    const label = Number.isFinite(segment.startSeconds) && Number.isFinite(segment.endSeconds)
      ? `[${formatSeconds(segment.startSeconds ?? 0)} – ${formatSeconds(segment.endSeconds ?? 0)}]`
      : '';
    return `${label} ${segment.text}`.trim();
  }).join('\n');
}

export function titleFromMinutes(markdown: string | null | undefined): string | null {
  if (!markdown) return null;
  const firstLine = markdown.split('\n').map((line) => line.trim()).find(Boolean) ?? '';
  const match = firstLine.match(/^#*\s*会议纪要[：:]\s*(.+)$/);
  return match?.[1]?.trim().slice(0, 160) ?? null;
}

export interface RemoteMeeting {
  id?: string;
  title?: string | null;
  date?: string;
  recorded_at?: number;
  reason?: string;
  minutes?: string;
  transcript?: string;
  segments?: readonly MeetingSegment[];
  revision?: string | number;
  reviewed?: boolean;
  state?: string;
}

export interface RemoteResult {
  id?: string;
  title?: string | null;
  state?: string;
  reason?: string;
  reviewed?: boolean;
  reviewKey?: string | null;
  recordingId?: string;
  transcriptText?: string;
  transcriptParts?: readonly { recordingId?: string; text?: string }[];
  revision?: string | number;
  edited?: boolean;
  minutesMarkdown?: string | null;
  minutesHtml?: string | null;
  minutesRevision?: number;
  minutesSourceHash?: string | null;
  minutesEdited?: boolean;
  minutesEditedStale?: boolean;
  audioIntegrity?: string;
  captureStatus?: string;
  warning?: string;
  recordingTime?: { recordedAt?: number; endedAt?: number; timeTrust?: string; interval?: { start: number; end: number } };
  processing?: MeetingItem['processing'];
  transcript?: { versionId?: string; sha256?: string; segments?: readonly MeetingSegment[]; durationSeconds?: number; recordedAt?: number; timeTrust?: string } | null;
}

export function aggregateRemote(item: RemoteMeeting, result: RemoteResult | null): MeetingItem {
  const recordedAt = result?.recordingTime?.recordedAt ?? item.recorded_at;
  const minutesMarkdown = result?.minutesMarkdown ?? item.minutes ?? '';
  const parsedTitle = titleFromMinutes(minutesMarkdown);
  const title = item.title?.trim() || parsedTitle || `会议 ${displayDate(recordedAt)}`;
  const segments = [...(result?.transcript?.segments ?? item.segments ?? [])];
  const originalText = result?.transcript
    ? transcriptText({ transcript: result.transcript })
    : result?.transcriptText ?? item.transcript ?? '';
  const revisionParts = [
    item.revision ?? '',
    result?.revision ?? '',
    item.state ?? '',
    result?.state ?? '',
    item.reviewed === true ? 'reviewed' : '',
    result?.reviewed === true ? 'reviewed' : '',
    result?.edited === true ? 'edited' : '',
    result?.minutesRevision ?? '',
    result?.transcript?.versionId ?? '',
  ].filter(Boolean);
  return {
    id: `meeting-service-${item.id ?? newId('remote')}`,
    title,
    date: item.date ?? displayDate(recordedAt),
    kind: 'server',
    state: result?.state ?? item.state ?? 'transcribed',
    reason: result?.reason ?? item.reason,
    status: 'completed',
    segments,
    minutes: minutesMarkdown,
    minutesMarkdown,
    minutesHtml: result?.minutesHtml ?? null,
    minutesRevision: result?.minutesRevision ?? 0,
    minutesSourceHash: result?.minutesSourceHash ?? null,
    minutesEdited: result?.minutesEdited ?? false,
    minutesEditedStale: result?.minutesEditedStale ?? false,
    originalText,
    actionDone: {},
    updatedAt: Date.now(),
    reviewed: result?.reviewed ?? item.reviewed ?? false,
    reviewKey: result?.reviewKey ?? null,
    audioIntegrity: result?.audioIntegrity,
    captureStatus: result?.captureStatus,
    warning: result?.warning,
    recordingTime: result?.recordingTime,
    processing: result?.processing,
    transcriptVersionId: result?.transcript?.versionId,
    transcriptSha: result?.transcript?.sha256,
    createdFrom: item.title?.trim() ? 'minutes-title' : parsedTitle ? 'minutes-title' : 'time',
    revision: revisionParts.join('|'),
    remoteId: item.id,
    recordingId: result?.recordingId,
    sourceUrl: defaultMeetingServiceUrl,
  };
}

export function mergeRemotes(state: MeetingsState, remotes: RemoteMeeting[], results: Map<string, RemoteResult | null>): { added: number; changed: number } {
  let added = 0;
  let changed = 0;
  for (const remote of remotes) {
    if (!remote.id) continue;
    const fresh = aggregateRemote(remote, results.get(remote.id) ?? null);
    const existing = state.items.find((item) => item.id === fresh.id);
    if (existing) {
      if (existing.revision === fresh.revision) continue;
      Object.assign(existing, fresh, {
        savedAssetId: existing.savedAssetId,
        transcriptAssetId: existing.transcriptAssetId,
        savedScope: existing.savedScope,
      });
      changed += 1;
    } else {
      state.items.unshift(fresh);
      added += 1;
    }
  }
  return { added, changed };
}

export function normalizeMeetingsState(raw: Partial<MeetingsState> | null): MeetingsState {
  const service: MeetingServiceState = {
    baseUrl: raw?.service?.baseUrl ?? defaultMeetingServiceUrl,
    enabled: false,
    lastSync: raw?.service?.lastSync ?? null,
  };
  const items: MeetingItem[] = Array.isArray(raw?.items) ? raw.items : [];
  items.forEach((item) => {
    item.segments = Array.isArray(item.segments) ? item.segments : [];
    item.minutes = item.minutes || '';
    item.originalText = item.originalText || '';
    item.actionDone = item.actionDone || {};
    item.revision = item.revision || '';
  });
  const activeId = raw?.activeId && items.some((item) => item.id === raw.activeId)
    ? raw.activeId
    : items[0]?.id ?? null;
  const previewTab = raw?.previewTab && ['minutes', 'transcript', 'actions'].includes(raw.previewTab)
    ? raw.previewTab
    : 'minutes';
  return { items, activeId, previewTab, service };
}
