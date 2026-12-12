import type { Material, Session } from './state';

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

export function formatMaterialQuote(material: Material): { text: string; comment: string; source: string } {
  return {
    text: `${material.name}\n${material.content}`,
    comment: `${material.version} · 演示资料`,
    source: `${material.name} · ${material.version} · 演示资料`,
  };
}
