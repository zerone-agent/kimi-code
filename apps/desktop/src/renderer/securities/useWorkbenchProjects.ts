import type { Ref } from 'vue';
import { restoreWorkbenches, useWorkbenchPersistence } from './persistence';
import { getKimiWebApi } from '../api';
import { provisionWorkbench, resolveLegacyWorkbench, type PendingProvision, type ProvisionPort } from './provisioning';
import type { Role } from './state';

export function useWorkbenchProjects(connected: Ref<boolean>, warn: (message: string) => void, canOpenDefault: () => boolean) {
  const ready = useWorkbenchPersistence(getKimiWebApi(), connected, warn, canOpenDefault);
  return {
    ready,
    restore: (current: () => boolean) => restoreWorkbenches(getKimiWebApi(), current, message => { throw new Error(message); }, canOpenDefault),
    provision: (port: Omit<ProvisionPort, 'api'>, input: { id: string; role: Role; name: string; blank?: boolean; legacyDeskId?: string; legacySessionId?: string }): Promise<PendingProvision> =>
      provisionWorkbench({ ...port, api: getKimiWebApi() }, input),
    getSession: (id: string) => getKimiWebApi().getSession(id),
    renameSession: (id: string, title: string) => getKimiWebApi().updateSession(id, { title }),
    getWorkspaces: () => getKimiWebApi().listWorkspaces(),
    resolveLegacy: (sessionIds: string[]) => resolveLegacyWorkbench(getKimiWebApi(), sessionIds),

  };
}
