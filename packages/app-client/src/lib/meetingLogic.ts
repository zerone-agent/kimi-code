import { newId } from './knowledgeAsset';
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

export function hasMeetingContent(item: Pick<MeetingItem, 'minutes' | 'originalText' | 'segments'>): boolean {
  if ((item.minutes ?? '').trim()) return true;
  if ((item.originalText ?? '').trim()) return true;
  return (item.segments?.length ?? 0) > 0;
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
    syncing: '正在同步',
    connected: '已连接',
    error: '同步失败',
    paused: '已断开',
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

export function meetingMinutesExportText(item: Pick<MeetingItem, 'minutes' | 'minutesMarkdown'>): string {
  return (item.minutesMarkdown ?? item.minutes ?? '').trim();
}

export function meetingDownloadTargetId(
  kind: 'audio' | 'minutes',
  item: Pick<MeetingItem, 'remoteId' | 'recordingId'>,
): string | null {
  if (kind === 'minutes') return item.remoteId ?? item.recordingId ?? null;
  return item.recordingId ?? item.remoteId ?? null;
}

export function meetingLibraryTitle(title: string): string {
  return `${title} · 会议记录`;
}

export function meetingLibraryBody(item: MeetingItem): string {
  const sourceLine = `来源：${provenanceOf(item)}${item.sourceFileName ? ` · ${item.sourceFileName}` : ''}`;
  const minutes = (item.minutes ?? '').trim();
  const transcript = transcriptOf(item).trim();
  return [
    item.title,
    item.date,
    sourceLine,
    '',
    '## 会议纪要',
    '',
    minutes,
    '',
    '## 原始转录',
    '',
    transcript,
  ].join('\n').trimEnd();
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
    recordingId: result?.recordingId ?? result?.transcriptParts?.[0]?.recordingId,
    sourceUrl: defaultMeetingServiceUrl,
  };
}

export function mergeRemotes(state: MeetingsState, remotes: RemoteMeeting[], results: Map<string, RemoteResult | null>): { added: number; changed: number } {
  let added = 0;
  let changed = 0;
  for (const remote of remotes) {
    if (!remote.id) continue;
    const fresh = aggregateRemote(remote, results.get(remote.id) ?? null);
    if (!hasMeetingContent(fresh)) continue;
    const existing = state.items.find((item) => item.id === fresh.id);
    if (existing) {
      if (existing.revision === fresh.revision
        && existing.reviewKey === fresh.reviewKey
        && existing.recordingId === fresh.recordingId) continue;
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

export function countEffectiveServerMeetings(
  state: MeetingsState,
  remotes: RemoteMeeting[],
  results: Map<string, RemoteResult | null>,
): number {
  let count = 0;
  for (const remote of remotes) {
    if (!remote.id) continue;
    const fresh = aggregateRemote(remote, results.get(remote.id) ?? null);
    const existing = state.items.find((item) => item.id === fresh.id);
    if (hasMeetingContent(fresh) || (existing !== undefined && hasMeetingContent(existing))) count += 1;
  }
  return count;
}

export function localSyncedRemoteIds(state: MeetingsState): Set<string> {
  const ids = new Set<string>();
  for (const item of state.items) {
    if (item.kind !== 'server' || !item.remoteId || !hasMeetingContent(item)) continue;
    ids.add(item.remoteId);
  }
  return ids;
}

export function isCompletedRemoteMeeting(remote: RemoteMeeting): boolean {
  return remote.state === 'completed';
}

export function completedRemoteMeetings(remotes: readonly RemoteMeeting[]): Array<RemoteMeeting & { id: string }> {
  return remotes.filter(
    (remote): remote is RemoteMeeting & { id: string } =>
      Boolean(remote.id) && isCompletedRemoteMeeting(remote),
  );
}

export function pendingRemoteMeetings(
  state: MeetingsState,
  remotes: readonly RemoteMeeting[],
): RemoteMeeting[] {
  const synced = localSyncedRemoteIds(state);
  return completedRemoteMeetings(remotes).filter((remote) => !synced.has(remote.id));
}

function pushRemovedMeeting(
  item: MeetingItem,
  removedIds: string[],
  removedAssetIds: string[],
): void {
  removedIds.push(item.id);
  if (item.savedAssetId) removedAssetIds.push(item.savedAssetId);
  if (item.transcriptAssetId) removedAssetIds.push(item.transcriptAssetId);
}

function commitMeetingItemFilter(
  state: MeetingsState,
  kept: MeetingItem[],
  removedIds: string[],
  removedAssetIds: string[],
): { removedIds: string[]; removedAssetIds: string[] } {
  state.items = kept;
  if (!kept.some((item) => item.id === state.activeId)) {
    state.activeId = kept[0]?.id ?? null;
  }
  return { removedIds, removedAssetIds };
}

export function removeServerMeetingsOutsideRemotes(
  state: MeetingsState,
  remotes: readonly RemoteMeeting[],
): { removedIds: string[]; removedAssetIds: string[] } {
  const remoteIds = new Set(completedRemoteMeetings(remotes).map((remote) => remote.id));
  const kept: MeetingItem[] = [];
  const removedIds: string[] = [];
  const removedAssetIds: string[] = [];
  for (const item of state.items) {
    if (item.kind !== 'server' || (item.remoteId !== undefined && remoteIds.has(item.remoteId))) {
      kept.push(item);
      continue;
    }
    pushRemovedMeeting(item, removedIds, removedAssetIds);
  }
  return commitMeetingItemFilter(state, kept, removedIds, removedAssetIds);
}

export function appendNewServerMeetings(
  state: MeetingsState,
  remotes: RemoteMeeting[],
  results: Map<string, RemoteResult | null>,
): { added: number; addedIds: string[] } {
  const existingIds = new Set(state.items.map((item) => item.id));
  const addedIds: string[] = [];
  for (const remote of remotes) {
    if (!remote.id) continue;
    const fresh = aggregateRemote(remote, results.get(remote.id) ?? null);
    if (!hasMeetingContent(fresh) || existingIds.has(fresh.id)) continue;
    state.items.unshift(fresh);
    existingIds.add(fresh.id);
    addedIds.push(fresh.id);
  }
  if (!state.items.some((item) => item.id === state.activeId)) {
    state.activeId = state.items[0]?.id ?? null;
  }
  return { added: addedIds.length, addedIds };
}

export function overwriteServerMeetings(
  state: MeetingsState,
  remotes: RemoteMeeting[],
  results: Map<string, RemoteResult | null>,
): { kept: number; removedIds: string[]; removedAssetIds: string[] } {
  const previousServer = state.items.filter((item) => item.kind === 'server');
  const previousById = new Map(previousServer.map((item) => [item.id, item]));
  const remoteIdSet = new Set(remotes.map((remote) => remote.id).filter((id): id is string => Boolean(id)));
  const nextServer: MeetingItem[] = [];
  const keptIds = new Set<string>();
  for (const remote of remotes) {
    if (!remote.id) continue;
    const fresh = aggregateRemote(remote, results.get(remote.id) ?? null);
    const existing = previousById.get(fresh.id);
    if (hasMeetingContent(fresh)) {
      if (existing) {
        fresh.savedAssetId = existing.savedAssetId;
        fresh.transcriptAssetId = existing.transcriptAssetId;
        fresh.savedScope = existing.savedScope;
      }
      nextServer.push(fresh);
      keptIds.add(fresh.id);
      continue;
    }
    if (existing && hasMeetingContent(existing)) {
      nextServer.push(existing);
      keptIds.add(existing.id);
    }
  }
  const removed = previousServer.filter((item) => {
    if (keptIds.has(item.id)) return false;
    if (!item.remoteId) return true;
    return !remoteIdSet.has(item.remoteId);
  });
  const removedAssetIds = removed
    .flatMap((item) => [item.savedAssetId, item.transcriptAssetId])
    .filter((id): id is string => Boolean(id));
  const localItems = state.items.filter((item) => item.kind !== 'server' && hasMeetingContent(item));
  state.items = [...nextServer, ...localItems];
  if (!state.items.some((item) => item.id === state.activeId)) {
    state.activeId = state.items[0]?.id ?? null;
  }
  return { kept: nextServer.length, removedIds: removed.map((item) => item.id), removedAssetIds };
}

export function pruneEmptyMeetings(state: MeetingsState): { removedIds: string[]; removedAssetIds: string[] } {
  const kept: MeetingItem[] = [];
  const removedIds: string[] = [];
  const removedAssetIds: string[] = [];
  for (const item of state.items) {
    if (hasMeetingContent(item)) {
      kept.push(item);
      continue;
    }
    pushRemovedMeeting(item, removedIds, removedAssetIds);
  }
  return commitMeetingItemFilter(state, kept, removedIds, removedAssetIds);
}

export function compactMeetingItemForPersist(item: MeetingItem): MeetingItem {
  if (!item.originalText.trim() || item.segments.length === 0) return item;
  return { ...item, segments: [] };
}

export function compactMeetingsStateForPersist(state: MeetingsState): MeetingsState {
  return {
    ...state,
    items: state.items.map(compactMeetingItemForPersist),
  };
}

export function normalizeMeetingsState(raw: Partial<MeetingsState> | null): MeetingsState {
  const service: MeetingServiceState = {
    baseUrl: raw?.service?.baseUrl ?? defaultMeetingServiceUrl,
    enabled: raw?.service?.enabled === true,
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
  const contentItems = items.filter((item) => hasMeetingContent(item));
  const activeId = raw?.activeId && contentItems.some((item) => item.id === raw.activeId)
    ? raw.activeId
    : contentItems[0]?.id ?? null;
  const previewTab = raw?.previewTab && ['minutes', 'transcript', 'actions'].includes(raw.previewTab)
    ? raw.previewTab
    : 'minutes';
  return { items: contentItems, activeId, previewTab, service };
}
