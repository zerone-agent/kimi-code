import { turnVisibleFinalText } from '@moonshot-ai/app-components';
import { v4 as randomUUID } from 'uuid';
import { prompts } from './roleTasks';
import type { Draft, Material, Session } from './state';

type Activation = {
  select: (id: string) => Promise<void>;
  openDraft: () => boolean;
  activeId: () => string | null;
  current: () => boolean;
};

export async function activateRealSession(session: Session, port: Activation): Promise<boolean> {
  if (session.kimiSessionId) {
    await port.select(session.kimiSessionId);
    return port.current() && port.activeId() === session.kimiSessionId;
  }
  return port.openDraft() && port.current() && !port.activeId();
}

export function workbenchDraftScope(session: Session): string | undefined {
  return session.kimiSessionId ? undefined : `securities:${session.id}`;
}

export function materialVersionLabel(material: Material): string {
  if (!material.provenance && material.name === '粘贴的报告正文' && material.version === '本会话 · 演示') return '本会话';
  return material.version;
}

export function materialProvenanceLabel(material: Pick<Material, 'provenance'>): string {
  if (material.provenance === 'market') return '市场行情';
  if (material.provenance === 'demo') return '演示资料';
  if (material.provenance === 'user') return '用户提供';
  if (material.provenance === 'model') return '模型生成';
  return '来源未标注';
}

export function formatMaterialQuote(material: Material): { text: string; comment: string; source: string } {
  const label = materialProvenanceLabel(material);
  const version = materialVersionLabel(material);
  return {
    text: `${material.name}\n${material.content}`,
    comment: `${version} · ${label}`,
    source: `${material.name} · ${version} · ${label}`,
  };
}

export function materialsInComposer(
  snapshot: import('@moonshot-ai/app-composer/model').ComposerDocumentSnapshot | undefined,
  materials: readonly Material[],
): Material[] {
  const known = new Map(materials.map((material) => {
    const quote = formatMaterialQuote(material);
    return [JSON.stringify([quote.source, quote.text]), material] as const;
  }));
  const result: Material[] = [];
  const seen = new Set<string>();
  for (const paragraph of snapshot?.doc.content ?? []) {
    for (const node of paragraph.content ?? []) {
      if (node.type !== 'quote') continue;
      const key = JSON.stringify([node.attrs?.source, node.attrs?.text]);
      const material = known.get(key);
      if (material && !seen.has(key)) {
        result.push(material);
        seen.add(key);
      }
    }
  }
  return result;
}

export interface RealReplyCandidate {
  turnId: string;
  taskTitle?: string;
  briefSources?: Material[];
  sentSources?: Material[];
  completedAt?: number;
  sessionId: string;
  text: string;
}

export function realReplyCandidate(
  turn: import('@moonshot-ai/app-core/client/types').ChatTurn,
  sessionId: string,
  active: boolean,
): RealReplyCandidate | null {
  if (turn.role !== 'assistant' || (turn.sessionId && turn.sessionId !== sessionId) || active) return null;
  if (turn.daemonTurnState && turn.daemonTurnState !== 'completed') return null;
  if (turn.blocks?.some((block) => block.streaming === true)) return null;
  const text = turnVisibleFinalText(turn);
  return text.trim() ? { turnId: turn.id, sessionId, text } : null;
}

export function replyDrafts(session: Session, turnId: string): Draft[] {
  return session.drafts.filter(draft => draft.sourceKind === 'model' && !draft.fromShared &&
    draft.originSessionId === session.id && draft.originMessageId === turnId);
}

export function completedTask(request: string, answer: string): string | undefined {
  for (const [key, name] of Object.entries({
    missing: '项目补件清单', crosscheck: '跨文件差异清单', roadshow: '路演资料清单',
    morning: '晨会简报', review: '研报核查清单', followup: '今日客户跟进', account: '账户沟通稿',
  })) {
    if (request.includes(prompts[key as keyof typeof prompts]) && answer.slice(0, 150).includes(name)) return name;
  }
  return undefined;
}

export function citedSources(reply: RealReplyCandidate): Material[] {
  return (reply.sentSources ?? reply.briefSources ?? []).filter(item => {
    const code = item.id.startsWith('range-') ? item.id.split('-')[1] : item.name;
    return code && (reply.text.includes('[' + code + ']') || reply.text.includes('【' + code + '】'));
  });
}

export function createRealReplyDraft(session: Session, reply: RealReplyCandidate): Draft | null {
  if (session.kimiSessionId !== reply.sessionId || !reply.text.trim()) return null;
  const existing = replyDrafts(session, reply.turnId)[0];
  if (existing) return existing;
  session.drafts.push({
    id: randomUUID(), name: reply.taskTitle ?? (reply.briefSources ? '晨会简报 · ' + reply.briefSources.map(item => item.security).join('、') : '模型回复草稿'), content: reply.text, created: reply.completedAt ?? Date.now(),
    sourceKind: 'model', originSessionId: session.id, originMessageId: reply.turnId,
    sources: citedSources(reply).map(item => ({ ...item })),
  });
  return session.drafts.at(-1) ?? null;
}

export function reportReviewReadiness(input: {
  text: string;
  snapshot?: import('@moonshot-ai/app-composer/model').ComposerDocumentSnapshot;
  reportSources?: string[];
  hasFile?: boolean;
}): 'not-review' | 'missing' | 'confirm' | 'confirm-file' | 'ready' {
  const reviewPattern = /(?:检查|核查|核对).{0,12}(?:报告|研报)|(?:报告|研报).{0,12}(?:检查|核查|核对)/;
  const nodes = input.snapshot?.doc.content?.flatMap((paragraph) => paragraph.content ?? []) ?? [];
  const text = nodes.filter((node) => node.type === 'text').map((node) => node.text ?? '').join(' ') || input.text;
  if (!reviewPattern.test(text)) return 'not-review';
  if (nodes.some((node) => node.type === 'pasted_text' && typeof node.attrs?.text === 'string' && node.attrs.text.trim() && !/^技能 · [^\n]+\n/.test(node.attrs.text))) return 'ready';
  if (nodes.some((node) => node.type === 'quote' && typeof node.attrs?.source === 'string' && input.reportSources?.includes(node.attrs.source))) return 'ready';
  if (input.hasFile) return 'confirm-file';
  const rest = text.replace(prompts.review, '').replace(/(?:请)?(?:检查|核查|核对).{0,12}(?:报告|研报)(?:中的数字、日期和出处)?[。.!！]?|(?:报告|研报).{0,12}(?:检查|核查|核对)[。.!！]?/g, '').trim();
  return rest ? 'confirm' : 'missing';
}
