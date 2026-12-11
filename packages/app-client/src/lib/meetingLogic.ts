import { newId, nowIso } from './knowledgeAsset';
import type {
  MeetingAction,
  MeetingItem,
  MeetingSegment,
  MeetingsState,
  MeetingServiceState,
} from './knowledgeTypes';

export const defaultMeetingServiceUrl = 'https://meeting-recorder.zerone.life/meeting-service/';

const demoSegments: MeetingSegment[] = [
  { id: 'demo-segment-1', time: '00:00', speaker: '林悦 · 主持人', text: '今天讨论澄远新能源的半年报。请把已确认事实、待核查判断和下一步工作分开记录。' },
  { id: 'demo-segment-2', time: '00:38', speaker: '周予 · 行业研究员', text: '演示财报摘录显示，本期净利润 2.40 亿元，上年同期 2.00 亿元，同比增长 20%。' },
  { id: 'demo-segment-3', time: '01:12', speaker: '陈珂 · 策略研究员', text: '利润增长不错，经营现金流应该也同步改善了，回款压力不大。' },
  { id: 'demo-segment-4', time: '01:48', speaker: '周予 · 行业研究员', text: '需要核实。经营现金流本期 1.10 亿元，上年同期 1.60 亿元；还要看应收账款和回款时点。' },
  { id: 'demo-segment-5', time: '02:25', speaker: '林悦 · 主持人', text: '周予今天 11:00 前核对现金流和应收明细；陈珂今天 14:00 前补充同业比较。结论暂标为待核实。' },
];

const demoMinutes = '会议主题\n新能源汽车行业晨会\n\n讨论要点\n1. 演示财报中净利润同比增长 20%，需结合经营现金流判断增长质量。\n2. 经营现金流从 1.60 亿元下降至 1.10 亿元，与“同步改善”的口头判断存在分歧。\n3. 核对期间口径、应收明细和回款时点后，再更新晨会材料。\n\n待核实事项\n仅凭财务摘录尚不能判断现金流下降原因，当前结论保持待核实。\n\n行动项\n周予：今天 11:00 前核对经营现金流与应收明细。\n陈珂：今天 14:00 前补充同业比较。\n\n来源说明\n人物、企业、金额和发言均为虚构演示材料。';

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
  if (item.kind === 'demo') {
    return [
      { text: '核对经营现金流和应收明细', owner: '周予', due: '今天 11:00' },
      { text: '补充同业比较，更新晨会材料', owner: '陈珂', due: '今天 14:00' },
    ];
  }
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
  if (item.kind === 'demo') return '演示样例';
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
  title?: string;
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
  state?: string;
  reason?: string;
  reviewed?: boolean;
  reviewKey?: string | null;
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
  const title = parsedTitle ?? item.title ?? `会议 ${displayDate(recordedAt)}`;
  const segments = [...(result?.transcript?.segments ?? item.segments ?? [])];
  const originalText = result?.transcript
    ? transcriptText({ transcript: result.transcript })
    : item.transcript ?? '';
  const revisionParts = [
    item.revision ?? '',
    item.state ?? '',
    item.reviewed === true ? 'reviewed' : '',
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
    createdFrom: parsedTitle ? 'minutes-title' : 'time',
    revision: revisionParts.join('|'),
    remoteId: item.id,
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
  if (!items.length) {
    items.push({
      id: 'meeting-demo-research',
      title: '新能源汽车行业晨会',
      date: '2026-12-10 09:00',
      kind: 'demo',
      state: 'completed',
      status: 'completed',
      segments: structuredClone(demoSegments),
      minutes: demoMinutes,
      minutesMarkdown: demoMinutes,
      originalText: '',
      actionDone: {},
      updatedAt: Date.now(),
      revision: 'demo',
    });
  }
  items.forEach((item) => {
    item.segments = Array.isArray(item.segments) ? item.segments : [];
    item.minutes = item.minutes || '';
    item.originalText = item.originalText || '';
    item.actionDone = item.actionDone || {};
    item.revision = item.revision || '';
    if (item.kind === 'demo') item.state = 'completed';
  });
  const activeId = raw?.activeId && items.some((item) => item.id === raw.activeId)
    ? raw.activeId
    : items[0]?.id ?? null;
  const previewTab = raw?.previewTab && ['minutes', 'transcript', 'actions'].includes(raw.previewTab)
    ? raw.previewTab
    : 'minutes';
  return { items, activeId, previewTab, service };
}
