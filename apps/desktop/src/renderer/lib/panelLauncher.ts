
import type { Translator } from '@moonshot-ai/app-core/contracts';
import { hasDesktopBridge } from '@moonshot-ai/app-core/lib';
import { panelLauncherOrder, panelRegistry, type PanelLauncherType } from '@moonshot-ai/app-client/panel';
import { resolvedBindingKeys } from '../composables/useShortcuts';
import { isDebugModeEnabled } from '@moonshot-ai/app-client/trace';

export function panelLauncherShortcutKeys(type: PanelLauncherType): string[] {
  switch (type) {
    case 'browser':
      return ['mod', 't'];
    case 'btw':
      return resolvedBindingKeys('toggleSideChat');
    case 'files':
      return resolvedBindingKeys('toggleFilesPanel');
    case 'diff':
    case 'term':
    case 'workbench':
    case 'dashboard':
    case 'inspector':
      return [];
  }
}

export interface PanelLauncherItem {
  type: PanelLauncherType;
  icon: string;
  label: string;
  keys: string[];
  disabled: boolean;
}

export function panelLauncherItems(
  canOpen: Record<'browser' | 'btw' | 'files' | 'dashboard', boolean> & Partial<Record<'workbench' | 'diff' | 'term', boolean>>,
  t: Translator,
): PanelLauncherItem[] {
  const desktop = hasDesktopBridge();
  const debug = isDebugModeEnabled();
  return panelLauncherOrder
    .filter((type) => type !== 'workbench' || canOpen.workbench)
    .filter((type) => type !== 'diff' || (canOpen.workbench ? !desktop : canOpen.diff))
    .filter((type) => type !== 'term' || (desktop && !canOpen.workbench && canOpen.term))
    .filter((type) => desktop || type !== 'browser')
    .filter((type) => debug || type !== 'inspector')
    .map((type) => ({
      type,
      icon: panelRegistry[type].icon,
      label: t(panelRegistry[type].i18nKey),
      keys: desktop ? panelLauncherShortcutKeys(type) : [],
      disabled: type !== 'inspector' && !canOpen[type],
    }));
}
