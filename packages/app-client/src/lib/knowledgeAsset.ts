import { v4 as randomUUID } from 'uuid';
import type {
  AssetScope,
  AssetSnapshot,
  AssetSource,
  AssetType,
  ContainerRef,
  KnowledgeAsset,
  LibraryFilter,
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
    meeting: '会议纪要',
    'meeting-transcript': '会议转录',
    artifact: '本地产物',
    sample: '演示资料',
    local: '本地产物',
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
}): KnowledgeAsset {
  const scope: AssetScope = spec.scope === 'team' ? 'team' : 'mine';
  const type: AssetType = spec.type && typeLabels[spec.type] ? typeLabels[spec.type] as AssetType : 'note';
  const asset: KnowledgeAsset = {
    id: spec.id || newId('kb'),
    title: String(spec.title || '未命名资料'),
    body: String(spec.body || ''),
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
  const nextTitle = String(title || '').trim() || '未命名资料';
  const nextBody = String(body || '');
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
    const title = String(spec.title || sourceKey.title).trim() || '未命名资料';
    const body = spec.body == null ? sourceKey.body : String(spec.body);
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
  const asset = makeAsset(spec);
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
        body: String(artifact.text ?? artifact.body ?? ''),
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
  ).reverse();
}

export function filteredAssets(state: LibraryState, containers: ContainerRef[]): KnowledgeAsset[] {
  let list: KnowledgeAsset[];
  if (state.filter === 'local') list = localAssets(containers);
  else list = [...state.assets];
  if (state.filter === 'recent') list.sort((a, b) => String(b.updatedAt).localeCompare(String(a.updatedAt)));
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

export function seedAssets(): KnowledgeAsset[] {
  const watchlist = makeAsset({
    id: 'kb-sample-watchlist',
    title: '新能源汽车 · 研究关注清单',
    body: '研究范围\n比亚迪、宁德时代、亿纬锂能。此名单仅用于演示工作流，不构成投资建议。\n\n每天先看什么\n1. 检索关注公司的正式公告，记录发布日期、标题及原文地址。\n2. 对比上一期财报：收入、归母净利润、现金流及口径变化。\n3. 标记需要核实的重大合同、产能计划和风险事项。\n\n与 Agent 协作\n把这份清单引用到工作台，在不同会话中持续追踪。每次引用保存当前版本快照。',
    type: 'report',
    scope: 'mine',
    tags: ['新能源', '晨会准备'],
    source: { kind: 'sample', id: 'research-watchlist', title: '演示资料 · 非实时研究结论' },
  });
  const citation = makeAsset({
    id: 'kb-sample-citation',
    title: '研究材料 · 数字与引用检查清单',
    body: '数字核对\n□ 数值、单位与原文一致，亿元和万元不混用。\n□ 区分累计值、单季值、同比、环比与百分点。\n□ 记录报告期和数据截至日期。\n\n引用核对\n□ 每个关键事实都有可回查的来源标题和原文位置。\n□ 公告、会议记录、新闻及研究判断分别标注。\n□ 多个来源不一致时并列列出。',
    type: 'note',
    scope: 'team',
    access: 'read',
    tags: ['引用规范', '团队只读'],
    source: { kind: 'sample', id: 'citation-checklist', title: '演示模板 · 非公司正式制度' },
  });
  return [watchlist, citation];
}

export function normalizeLibraryState(raw: Partial<LibraryState> | null): LibraryState {
  const base: LibraryState = {
    assets: Array.isArray(raw?.assets) ? raw.assets : seedAssets(),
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
