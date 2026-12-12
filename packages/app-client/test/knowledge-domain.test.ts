import { describe, expect, it } from 'vitest';
import {
  addAsset,
  commitAsset,
  createSnapshot,
  filteredAssets,
  localAssets,
  makeAsset,
  normalizeLibraryState,
} from '../src/lib/knowledgeAsset';
import { aggregateRemote, mergeRemotes, normalizeMeetingsState, titleFromMinutes, transcriptOf } from '../src/lib/meetingLogic';
import type { LibraryState, MeetingsState } from '../src/lib/knowledgeTypes';

function library(): LibraryState {
  return normalizeLibraryState({ assets: [], activeId: null, filter: 'all', query: '', editingId: null, collapsed: {} });
}

describe('knowledge asset domain', () => {
  it('creates an asset with an initial snapshot at version 1', () => {
    const asset = makeAsset({ id: 'kb-1', title: '笔记', body: '正文', source: { kind: 'sample', id: 's1', title: '来源' } });
    expect(asset.version).toBe(1);
    expect(asset.versions).toHaveLength(1);
    expect(asset.versions[0]?.change).toBe('首次入库');
  });

  it('increments version and appends a snapshot only when content changes', () => {
    const asset = makeAsset({ title: '笔记', body: '正文' });
    expect(commitAsset(asset, '笔记', '正文')).toBe(false);
    expect(asset.version).toBe(1);
    expect(commitAsset(asset, '新标题', '新正文')).toBe(true);
    expect(asset.version).toBe(2);
    expect(asset.versions).toHaveLength(2);
    expect(asset.versions[1]?.change).toBe('编辑保存');
  });

  it('refuses to commit read-only and local assets', () => {
    const readOnly = makeAsset({ title: '团队', access: 'read' });
    expect(commitAsset(readOnly, 'X', 'Y')).toBe(false);
    const local = makeAsset({ title: '产物', local: true });
    expect(commitAsset(local, 'X', 'Y')).toBe(false);
  });

  it('updates the same asset idempotently by source kind and id', () => {
    const state = library();
    const first = addAsset(state, { title: '纪要', body: 'A', type: 'meeting', source: { kind: 'meeting', id: 'm1', title: '会议' } });
    const second = addAsset(state, { title: '纪要', body: 'B', type: 'meeting', source: { kind: 'meeting', id: 'm1', title: '会议' } });
    expect(state.assets).toHaveLength(1);
    expect(second?.id).toBe(first?.id);
    expect(second?.version).toBe(2);
    expect(second?.body).toBe('B');
  });

  it('does not overwrite a read-only team asset coming from the same source', () => {
    const state = library();
    const team = makeAsset({ title: '模板', body: '原文', scope: 'team', access: 'read', source: { kind: 'meeting', id: 'm2', title: '会议' } });
    state.assets.push(team);
    const result = addAsset(state, { title: '模板', body: '覆盖', source: { kind: 'meeting', id: 'm2', title: '会议' } });
    expect(result?.body).toBe('原文');
    expect(team.version).toBe(1);
  });

  it('filters assets by query across title body tags and source', () => {
    const state = library();
    addAsset(state, { title: '新能源跟踪', body: '现金流', tags: ['晨会'], source: { kind: 'sample', id: 's', title: '研报' } });
    addAsset(state, { title: '无关', body: '其他' });
    state.query = '晨会';
    expect(filteredAssets(state, [])).toHaveLength(1);
    state.query = '研报';
    expect(filteredAssets(state, [])).toHaveLength(1);
    state.query = '不存在';
    expect(filteredAssets(state, [])).toHaveLength(0);
  });

  it('maps readable workspace artifacts to read-only local assets', () => {
    const assets = localAssets([{ id: 'w1', name: '工作台', artifacts: [{ id: 'a1', title: '产物', text: '正文', updatedAt: 1 }] }]);
    expect(assets).toHaveLength(1);
    expect(assets[0]?.local).toBe(true);
    expect(assets[0]?.access).toBe('read');
    expect(assets[0]?.body).toBe('正文');
  });

  it('stores the full content in each snapshot', () => {
    const asset = makeAsset({ title: 'A', body: 'one' });
    commitAsset(asset, 'A', 'two', '修改');
    expect(createSnapshot(asset, 'x').body).toBe('two');
    expect(asset.versions[1]?.body).toBe('two');
  });
});

describe('meeting domain', () => {
  it('parses title from the first line of minutes markdown', () => {
    expect(titleFromMinutes('# 会议纪要：行业晨会\n\n正文')).toBe('行业晨会');
    expect(titleFromMinutes('无标题正文')).toBeNull();
    expect(titleFromMinutes(null)).toBeNull();
  });

  it('renders transcript from segments with time and speaker', () => {
    const state = normalizeMeetingsState(null);
    expect(state.items).toHaveLength(0);
    const item = aggregateRemote({ id: 'm1', recorded_at: 1796957993 }, null);
    item.originalText = '';
    item.segments = [{ time: '00:01', speaker: '甲', text: '你好' }];
    expect(transcriptOf(item)).toContain('[00:01] 甲');
    expect(transcriptOf(item)).toContain('你好');
  });

  it('aggregates remote metadata and result into a meeting item', () => {
    const item = aggregateRemote(
      { id: 'r1', recorded_at: 1796957993 },
      {
        minutesMarkdown: '# 会议纪要：远程会议\n\n内容',
        transcript: { versionId: 'v1', segments: [{ id: 's0', text: '发言', startSeconds: 0, endSeconds: 3 }] },
        minutesRevision: 2,
      },
    );
    expect(item.kind).toBe('server');
    expect(item.title).toBe('远程会议');
    expect(item.createdFrom).toBe('minutes-title');
    expect(item.minutesRevision).toBe(2);
    expect(item.segments).toHaveLength(1);
    expect(item.revision).toContain('v1');
  });

  it('merges remote meetings idempotently by revision', () => {
    const state: MeetingsState = normalizeMeetingsState({ items: [], activeId: null, previewTab: 'minutes' });
    state.items = [];
    const withContent = new Map([['x1', { id: 'x1', minutesMarkdown: 'minutes body', revision: 'r1' }]]);
    const first = mergeRemotes(state, [{ id: 'x1', title: 'A', revision: 'r1' }], withContent);
    expect(first.added).toBe(1);
    expect(state.items).toHaveLength(1);
    const second = mergeRemotes(state, [{ id: 'x1', title: 'A', revision: 'r1' }], withContent);
    expect(second.added).toBe(0);
    expect(second.changed).toBe(0);
    const third = mergeRemotes(
      state,
      [{ id: 'x1', title: 'A', revision: 'r2' }],
      new Map([['x1', { id: 'x1', minutesMarkdown: 'minutes body', revision: 'r2' }]]),
    );
    expect(third.changed).toBe(1);
    expect(state.items[0]?.revision).toContain('r2');
  });

  it('starts with an empty meeting list and no demo content', () => {
    const state = normalizeMeetingsState(null);
    expect(state.items).toHaveLength(0);
    expect(state.service.enabled).toBe(false);
  });

  it('prefers the collection title and preserves the recording id for write operations', () => {
    const item = aggregateRemote(
      { id: 'c1', title: '合集标题', recorded_at: 1796957993 },
      { recordingId: 'r1', transcriptText: '转录正文', minutesMarkdown: '# 会议纪要：纪要标题\n\n内容' },
    );
    expect(item.title).toBe('合集标题');
    expect(item.recordingId).toBe('r1');
    expect(item.originalText).toBe('转录正文');
    expect(item.kind).toBe('server');
  });
});
