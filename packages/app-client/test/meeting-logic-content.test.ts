import { describe, expect, it } from 'vitest';
import {
  appendNewServerMeetings,
  compactMeetingsStateForPersist,
  hasMeetingContent,
  meetingDownloadTargetId,
  meetingLibraryBody,
  meetingLibraryTitle,
  meetingMinutesExportText,
  normalizeMeetingsState,
  overwriteServerMeetings,
  pendingRemoteMeetings,
  pruneEmptyMeetings,
  removeServerMeetingsOutsideRemotes,
} from '../src/lib/meetingLogic';
import type { MeetingItem, MeetingsState } from '../src/lib/knowledgeTypes';

describe('meeting content gates', () => {
  it('skips already synced remote ids for incremental sync', () => {
    const state: MeetingsState = {
      items: [
        {
          id: 'meeting-service-a',
          title: 'kept',
          date: '1',
          kind: 'server',
          state: 'completed',
          status: 'completed',
          segments: [],
          minutes: 'local',
          originalText: '',
          actionDone: {},
          updatedAt: 1,
          revision: '1',
          remoteId: 'a',
        },
      ],
      activeId: 'meeting-service-a',
      previewTab: 'minutes',
      service: { baseUrl: '', enabled: true, lastSync: null },
    };
    const pending = pendingRemoteMeetings(state, [
      { id: 'a', title: 'kept', state: 'completed' },
      { id: 'b', title: 'new', state: 'completed' },
      { id: 'c', title: 'in progress', state: 'processing' },
      { id: 'd', title: 'missing state' },
    ]);
    expect(pending.map((item) => item.id)).toEqual(['b']);
    const appended = appendNewServerMeetings(
      state,
      pending,
      new Map([['b', { id: 'b', minutesMarkdown: '# 会议纪要：new\nbody', recordingId: 'rec-b' }]]),
    );
    expect(appended.added).toBe(1);
    expect(state.items).toHaveLength(2);
    expect(state.items.some((item) => item.remoteId === 'a' && item.minutes === 'local')).toBe(true);
  });

  it('treats locally removed completed meetings as pending so the next sync can restore them', () => {
    const state: MeetingsState = {
      items: [],
      activeId: null,
      previewTab: 'minutes',
      service: { baseUrl: '', enabled: true, lastSync: null },
    };
    const pending = pendingRemoteMeetings(state, [
      { id: 'gone-local', title: 'removed locally', state: 'completed' },
    ]);
    expect(pending.map((item) => item.id)).toEqual(['gone-local']);
  });

  it('drops local server meetings that are not in the completed remote set', () => {
    const state: MeetingsState = {
      items: [
        {
          id: 'meeting-service-keep',
          title: 'keep',
          date: '1',
          kind: 'server',
          state: 'completed',
          status: 'completed',
          segments: [],
          minutes: 'keep',
          originalText: '',
          actionDone: {},
          updatedAt: 1,
          revision: '1',
          remoteId: 'keep',
          savedAssetId: 'asset-keep',
        },
        {
          id: 'meeting-service-stale',
          title: 'stale',
          date: '2',
          kind: 'server',
          state: 'transcribed',
          status: 'completed',
          segments: [],
          minutes: 'stale',
          originalText: '',
          actionDone: {},
          updatedAt: 2,
          revision: '1',
          remoteId: 'stale',
          savedAssetId: 'asset-stale',
        },
        {
          id: 'meeting-import-1',
          title: 'import',
          date: '3',
          kind: 'import',
          state: 'completed',
          status: 'completed',
          segments: [],
          minutes: 'import',
          originalText: '',
          actionDone: {},
          updatedAt: 3,
          revision: '',
        },
      ],
      activeId: 'meeting-service-stale',
      previewTab: 'minutes',
      service: { baseUrl: '', enabled: true, lastSync: null },
    };
    const removed = removeServerMeetingsOutsideRemotes(state, [
      { id: 'keep', title: 'keep', state: 'completed' },
      { id: 'ignored', title: 'ignored', state: 'processing' },
    ]);
    expect(removed.removedIds).toEqual(['meeting-service-stale']);
    expect(removed.removedAssetIds).toEqual(['asset-stale']);
    expect(state.items.map((item) => item.id)).toEqual(['meeting-service-keep', 'meeting-import-1']);
    expect(state.activeId).toBe('meeting-service-keep');
  });

  it('exports local minutes and prefers collection id for minutes download', () => {
    expect(meetingMinutesExportText({ minutes: 'a', minutesMarkdown: 'b' })).toBe('b');
    expect(meetingMinutesExportText({ minutes: 'a' })).toBe('a');
    expect(meetingDownloadTargetId('minutes', { remoteId: 'collection', recordingId: 'recording' })).toBe('collection');
    expect(meetingDownloadTargetId('audio', { remoteId: 'collection', recordingId: 'recording' })).toBe('recording');
  });

  it('builds a single library record with minutes then transcript sections', () => {
    const item: MeetingItem = {
      id: 'm1',
      title: '周会',
      date: '今天',
      kind: 'server',
      state: 'completed',
      status: 'completed',
      segments: [],
      minutes: '纪要正文',
      originalText: '转录正文',
      actionDone: {},
      updatedAt: 1,
      revision: '1',
    };
    expect(meetingLibraryTitle(item.title)).toBe('周会 · 会议记录');
    expect(meetingLibraryBody(item)).toContain('## 会议纪要');
    expect(meetingLibraryBody(item)).toContain('纪要正文');
    expect(meetingLibraryBody(item)).toContain('## 原始转录');
    expect(meetingLibraryBody(item)).toContain('转录正文');
    const transcriptOnly = meetingLibraryBody({ ...item, minutes: '', originalText: '仅转录' });
    expect(transcriptOnly).toContain('## 会议纪要');
    expect(transcriptOnly).toContain('## 原始转录');
    expect(transcriptOnly).toContain('仅转录');
    expect(transcriptOnly.indexOf('## 会议纪要')).toBeLessThan(transcriptOnly.indexOf('## 原始转录'));
  });

  it('treats minutes or transcript as content', () => {
    expect(hasMeetingContent({ minutes: 'a', originalText: '', segments: [] })).toBe(true);
    expect(hasMeetingContent({ minutes: '', originalText: 'b', segments: [] })).toBe(true);
    expect(hasMeetingContent({ minutes: '', originalText: '', segments: [{ time: '0', speaker: '', text: 'hi' }] })).toBe(true);
    expect(hasMeetingContent({ minutes: '  ', originalText: '', segments: [] })).toBe(false);
  });

  it('preserves service.enabled when normalizing persisted state', () => {
    const enabled = normalizeMeetingsState({
      items: [],
      activeId: null,
      previewTab: 'minutes',
      service: { baseUrl: 'https://example.test/', enabled: true, lastSync: '昨天' },
    });
    expect(enabled.service.enabled).toBe(true);
    expect(enabled.service.lastSync).toBe('昨天');
    const disabled = normalizeMeetingsState({
      items: [],
      activeId: null,
      previewTab: 'minutes',
      service: { baseUrl: 'https://example.test/', enabled: false, lastSync: null },
    });
    expect(disabled.service.enabled).toBe(false);
  });

  it('drops segments from persist snapshot when originalText is present', () => {
    const state: MeetingsState = {
      items: [
        {
          id: 'ok',
          title: 'ok',
          date: '1',
          kind: 'server',
          state: 'completed',
          status: 'completed',
          segments: [{ time: '0', speaker: 'A', text: 'hello' }],
          minutes: 'minutes',
          originalText: 'hello',
          actionDone: {},
          updatedAt: 1,
          revision: '1',
        },
      ],
      activeId: 'ok',
      previewTab: 'minutes',
      service: { baseUrl: '', enabled: true, lastSync: null },
    };
    const compacted = compactMeetingsStateForPersist(state);
    expect(compacted.items[0]?.segments).toEqual([]);
    expect(compacted.items[0]?.originalText).toBe('hello');
    expect(state.items[0]?.segments).toHaveLength(1);
  });

  it('drops empty meetings while normalizing', () => {
    const state = normalizeMeetingsState({
      items: [
        {
          id: 'empty',
          title: 'empty',
          date: '1',
          kind: 'import',
          state: 'completed',
          status: 'completed',
          segments: [],
          minutes: '',
          originalText: '',
          actionDone: {},
          updatedAt: 1,
          revision: '',
        },
        {
          id: 'ok',
          title: 'ok',
          date: '1',
          kind: 'import',
          state: 'completed',
          status: 'completed',
          segments: [],
          minutes: 'minutes',
          originalText: '',
          actionDone: {},
          updatedAt: 1,
          revision: '',
        },
      ],
      activeId: 'empty',
      previewTab: 'minutes',
      service: { baseUrl: '', enabled: false, lastSync: null },
    });
    expect(state.items.map((item) => item.id)).toEqual(['ok']);
    expect(state.activeId).toBe('ok');
  });

  it('overwrites server meetings and reports removed asset ids', () => {
    const state: MeetingsState = {
      items: [
        {
          id: 'meeting-service-a',
          title: 'old',
          date: '1',
          kind: 'server',
          state: 'completed',
          status: 'completed',
          segments: [],
          minutes: 'old',
          originalText: '',
          actionDone: {},
          updatedAt: 1,
          revision: '1',
          remoteId: 'a',
          savedAssetId: 'asset-a',
        },
      ],
      activeId: 'meeting-service-a',
      previewTab: 'minutes',
      service: { baseUrl: '', enabled: true, lastSync: null },
    };
    const result = overwriteServerMeetings(state, [{ id: 'b', title: 'new' }], new Map([
      ['b', { id: 'b', minutesMarkdown: '# 会议纪要：new\nbody', recordingId: 'rec-b' }],
    ]));
    expect(result.kept).toBe(1);
    expect(result.removedIds).toEqual(['meeting-service-a']);
    expect(result.removedAssetIds).toEqual(['asset-a']);
    expect(state.items).toHaveLength(1);
    expect(state.items[0]?.remoteId).toBe('b');
    expect(state.items[0]?.recordingId).toBe('rec-b');
  });

  it('keeps local content when remote result is empty or missing', () => {
    const state: MeetingsState = {
      items: [
        {
          id: 'meeting-service-a',
          title: 'kept',
          date: '1',
          kind: 'server',
          state: 'completed',
          status: 'completed',
          segments: [],
          minutes: 'local minutes',
          originalText: '',
          actionDone: {},
          updatedAt: 1,
          revision: '1',
          remoteId: 'a',
          savedAssetId: 'asset-a',
        },
      ],
      activeId: 'meeting-service-a',
      previewTab: 'minutes',
      service: { baseUrl: '', enabled: true, lastSync: null },
    };
    const result = overwriteServerMeetings(state, [{ id: 'a', title: null }], new Map([
      ['a', null],
    ]));
    expect(result.kept).toBe(1);
    expect(result.removedIds).toEqual([]);
    expect(state.items).toHaveLength(1);
    expect(state.items[0]?.minutes).toBe('local minutes');
    expect(state.items[0]?.savedAssetId).toBe('asset-a');
  });

  it('prunes empty local history', () => {
    const state: MeetingsState = {
      items: [
        {
          id: 'empty',
          title: 'empty',
          date: '1',
          kind: 'import',
          state: 'completed',
          status: 'completed',
          segments: [],
          minutes: '',
          originalText: '',
          actionDone: {},
          updatedAt: 1,
          revision: '',
          savedAssetId: 'x',
        },
      ],
      activeId: 'empty',
      previewTab: 'minutes',
      service: { baseUrl: '', enabled: false, lastSync: null },
    };
    const pruned = pruneEmptyMeetings(state);
    expect(pruned.removedIds).toEqual(['empty']);
    expect(pruned.removedAssetIds).toEqual(['x']);
    expect(state.items).toEqual([]);
  });
});
