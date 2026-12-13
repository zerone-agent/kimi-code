import type { Ref } from 'vue';
import { useWorkbenchPersistence } from './persistence';
import { getKimiWebApi } from '../api';
import { provisionWorkbench, resolveLegacyWorkbench, type PendingProvision, type ProvisionPort } from './provisioning';
import type { Role } from './state';

export function useWorkbenchProjects(connected: Ref<boolean>, warn: (message: string) => void) {
  useWorkbenchPersistence(getKimiWebApi(), connected, warn);
  return {
    provision: (port: Omit<ProvisionPort, 'api'>, input: { id: string; role: Role; name: string; legacyDeskId?: string; legacySessionId?: string }): Promise<PendingProvision> =>
      provisionWorkbench({ ...port, api: getKimiWebApi() }, input),
    getSession: (id: string) => getKimiWebApi().getSession(id),
    renameSession: (id: string, title: string) => getKimiWebApi().updateSession(id, { title }),
    getWorkspaces: () => getKimiWebApi().listWorkspaces(),
    resolveLegacy: (sessionIds: string[]) => resolveLegacyWorkbench(getKimiWebApi(), sessionIds),

  };
}
