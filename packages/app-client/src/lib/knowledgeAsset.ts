import { v4 as randomUUID } from 'uuid';
import type {
  AssetScope,
  AssetSnapshot,
  AssetSource,
  AssetType,
  ContainerRef,
  KnowledgeAsset,
  LibraryState,
} from './knowledgeTypes';

const typeLabels: Record<string, AssetType> = {
  meeting: 'meeting',
  note: 'note',
  report: 'report',
};

export function newId(prefix: string): string {
  return `${prefix}-${randomUUID()}`;
}

export function nowIso(): string {
  return new Date().toISOString();
}

function formatDate(value: string): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '刚刚';
  return date.toLocaleString('zh-CN', {
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  });
}

export function scopeLabel(asset: KnowledgeAsset): string {
  if (asset.local) return '本地产物';
  return asset.scope === 'team' ? '团队空间' : '我的资料';
}

export function typeLabel(asset: KnowledgeAsset): string {
  if (asset.type === 'meeting') return '会议纪要';
  if (asset.type === 'report') return '研究资料';
  return '知识笔记';
}

export function sourceLabel(asset: KnowledgeAsset): string {
  const source = asset.source;
  if (asset.local && source) return `${source.containerName ?? '工作台'} / ${source.title}`;
  if (!source) return '在资料库中新建';
  const prefix: Record<string, string> = {
    meeting: '会议记录',
    'meeting-transcript': '会议转录',
    artifact: '本地产物',
    sample: '演示资料',
    local: '本地产物',
    upload: '上传文件',
  };
  const kind = prefix[source.kind] ?? '来源';
  const container = source.containerName ? `${source.containerName} / ` : '';
  return `${kind} · ${container}${source.title || source.id}`;
}

export function displayMeta(asset: KnowledgeAsset): string {
  if (asset.local) return asset.source?.containerName ?? '工作台';
  return `v${asset.version} · ${asset.access === 'read' ? '只读' : formatDate(asset.updatedAt)}`;
}

export function createSnapshot(asset: KnowledgeAsset, change: string): AssetSnapshot {
  return {
    version: asset.version,
    title: asset.title,
    body: asset.body,
    scope: asset.scope,
    type: asset.type,
    source: asset.source ? JSON.parse(JSON.stringify(asset.source)) as AssetSource : null,
    tags: [...asset.tags],
    updatedAt: asset.updatedAt,
    change: change || '保存资料',
  };
}

export function makeAsset(spec: {
  id?: string;
  title?: string;
  body?: string;
  scope?: string;
  type?: string;
  source?: AssetSource | null;
  tags?: string[];
  access?: string;
  local?: boolean;
  file?: KnowledgeAsset['file'];
}): KnowledgeAsset {
  const scope: AssetScope = spec.scope === 'team' ? 'team' : 'mine';
  const type: AssetType = spec.type && typeLabels[spec.type] ? typeLabels[spec.type] as AssetType : 'note';
  const asset: KnowledgeAsset = {
    id: spec.id || newId('kb'),
    title: spec.title || '未命名资料',
    body: spec.body || '',
    scope,
    type,
    source: spec.source ? JSON.parse(JSON.stringify(spec.source)) as AssetSource : null,
    tags: Array.isArray(spec.tags) ? spec.tags.map(String) : [],
    version: 1,
    versions: [],
    updatedAt: nowIso(),
    access: spec.access === 'read' ? 'read' : 'edit',
    local: spec.local === true,
  };
  if (spec.file) asset.file = JSON.parse(JSON.stringify(spec.file)) as KnowledgeAsset['file'];
  asset.versions.push(createSnapshot(asset, '首次入库'));
  return asset;
}

export function commitAsset(
  asset: KnowledgeAsset | null,
  title: string,
  body: string,
  change?: string,
): boolean {
  if (!asset || asset.access === 'read' || asset.local) return false;
  const nextTitle = (title || '').trim() || '未命名资料';
  const nextBody = body || '';
  if (asset.title === nextTitle && asset.body === nextBody && !change) return false;
  asset.title = nextTitle;
  asset.body = nextBody;
  asset.version += 1;
  asset.updatedAt = nowIso();
  asset.versions.push(createSnapshot(asset, change || '编辑保存'));
  return true;
}

export interface AddAssetSpec {
  id?: string;
  title?: string;
  body?: string;
  scope?: string;
  type?: string;
  source?: AssetSource;
  tags?: string[];
  access?: string;
  file?: KnowledgeAsset['file'];
}

export function addAsset(state: LibraryState, spec: AddAssetSpec, onReadOnly?: () => void): KnowledgeAsset | null {
  if (!spec || typeof spec !== 'object') return null;
  const sourceKey = spec.source?.kind && spec.source?.id
    ? state.assets.find((item) => item.source?.kind === spec.source?.kind && item.source?.id === spec.source?.id)
    : undefined;
  if (sourceKey) {
    if (sourceKey.access === 'read') {
      onReadOnly?.();
      return sourceKey;
    }
    const title = (spec.title || sourceKey.title).trim() || '未命名资料';
    const body = spec.body ?? sourceKey.body;
    const scope: AssetScope = spec.scope === 'team' || spec.scope === 'mine'
      ? spec.scope
      : sourceKey.scope === 'team' ? 'team' : 'mine';
    const type: AssetType = spec.type && typeLabels[spec.type] ? typeLabels[spec.type] as AssetType : sourceKey.type;
    const source: AssetSource | null = spec.source
      ? JSON.parse(JSON.stringify({ ...sourceKey.source, ...spec.source })) as AssetSource
      : sourceKey.source;
    const tags = Array.isArray(spec.tags) ? spec.tags.map(String) : sourceKey.tags;
    const moved = scope !== sourceKey.scope;
    const changed = title !== sourceKey.title
      || body !== sourceKey.body
      || moved
      || type !== sourceKey.type
      || JSON.stringify(source) !== JSON.stringify(sourceKey.source)
      || JSON.stringify(tags) !== JSON.stringify(sourceKey.tags);
    if (changed) {
      Object.assign(sourceKey, { scope, type, source, tags });
      commitAsset(sourceKey, title, body, moved ? `更新资料并移至${scope === 'team' ? '团队空间' : '我的资料'}` : '来源资料更新');
    }
    return sourceKey;
  }
  const asset = makeAsset({
    ...spec,
    ...(spec.file ? { file: spec.file } : {}),
  });
  state.assets.unshift(asset);
  return asset;
}

export function localAssets(containers: ContainerRef[]): KnowledgeAsset[] {
  return containers.flatMap((container) =>
    (container.artifacts || [])
      .filter((artifact) => artifact && (typeof artifact.text === 'string' || typeof artifact.body === 'string'))
      .map((artifact) => makeAsset({
        id: `local:${container.id}:${artifact.id}`,
        title: artifact.title || '未命名产物',
        body: artifact.text ?? artifact.body ?? '',
        scope: 'local',
        type: 'report',
        tags: [container.name || '工作台'],
        access: 'read',
        local: true,
        source: {
          kind: 'local',
          id: `${container.id}:${artifact.id}`,
          title: artifact.title || '未命名产物',
          containerId: container.id,
          containerName: container.name || '工作台',
          artifactId: artifact.id,
        },
      })),
  ).toReversed();
}

export function filteredAssets(state: LibraryState, containers: ContainerRef[]): KnowledgeAsset[] {
  let list: KnowledgeAsset[];
  if (state.filter === 'local') list = localAssets(containers);
  else list = [...state.assets];
  if (state.filter === 'recent') list = list.toSorted((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  const query = state.query.trim().toLowerCase();
  if (!query) return list;
  return list.filter((asset) =>
    [asset.title, asset.body, asset.tags.join(' '), asset.source?.title ?? '']
      .join(' ')
      .toLowerCase()
      .includes(query),
  );
}

export function activeAsset(state: LibraryState, containers: ContainerRef[]): KnowledgeAsset | null {
  const list = filteredAssets(state, containers);
  const selected = list.find((asset) => asset.id === state.activeId) ?? list[0] ?? null;
  if (selected) state.activeId = selected.id;
  return selected;
}

export function normalizeLibraryState(raw: Partial<LibraryState> | null): LibraryState {
  const base: LibraryState = {
    assets: Array.isArray(raw?.assets) ? raw.assets : [],
    activeId: raw?.activeId ?? null,
    filter: raw?.filter ?? 'all',
    query: raw?.query ?? '',
    editingId: raw?.editingId ?? null,
    collapsed: raw?.collapsed ?? {},
  };
  base.assets.forEach((asset) => {
    asset.version = Number.isInteger(asset.version) && asset.version > 0 ? asset.version : 1;
    asset.versions = Array.isArray(asset.versions) && asset.versions.length
      ? asset.versions
      : [createSnapshot(asset, '首次入库')];
    asset.tags = Array.isArray(asset.tags) ? asset.tags : [];
  });
  return base;
}
