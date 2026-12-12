import { createTestHome } from '@moonshot-ai/testkit/fixtures';
import { expect, it, onTestFinished } from 'vitest';
import { DashboardService } from '#/app/dashboard/dashboardService';
import { createDashboardWidget } from '#/app/dashboard/dashboard';
import type { IFlagService } from '#/app/flag/flag';
import type { IProjectService, Project } from '#/app/project/project';
import type { ISessionManager } from '#/app/sessionManager/sessionManager';
import { noopTelemetryService } from '#/app/telemetry/telemetry';
import { JsonAtomicDocumentStore } from '#/persistence/backends/node-fs/atomicDocumentStore';
import { FileStorageService } from '#/persistence/backends/node-fs/fileStorageService';
import { ProjectTrustStore } from '#/project/projectTrust/projectTrustStore';
import { stubBootstrap } from '../bootstrap/stubs';
import { stubConfigService } from '../config/stubs';

async function setup() {
  const home = await createTestHome('dashboard-service');
  onTestFinished(() => home.remove());
  const docs = new JsonAtomicDocumentStore(new FileStorageService(home.home));
  const bootstrap = stubBootstrap(home.home);
  const trusts = new ProjectTrustStore(docs, noopTelemetryService, bootstrap, stubConfigService());
  onTestFinished(() => trusts.dispose());
  const project: Project = { id: 'workspace', root: home.workspace, additionalDirs: [], kind: 'managed', name: 'Test', createdAt: 0, lastOpenedAt: 0 };
  let exists = true;
  let enabled = true;
  let archived = false;
  let projectId = project.id;
  const projects = { get: async (id: string) => exists && id === project.id ? project : undefined } as unknown as IProjectService;
  const sessions = { status: async (id: string) => id === 'session' ? { id, projectId, archived } : undefined } as unknown as ISessionManager;
  const flags = { enabled: () => enabled } as unknown as IFlagService;
  const open = () => new DashboardService(docs, bootstrap, flags, projects, trusts, sessions);
  return {
    open, service: open(), trust: trusts.forProject(project),
    disable: () => { enabled = false; },
    removeProject: () => { exists = false; },
    archiveSession: () => { archived = true; },
    moveSession: () => { projectId = 'other'; },
  };
}

it('requires an explicit grant and a trusted matching execution workspace, including after restart', async () => {
  const { service, open, trust } = await setup();
  const board = await service.create({ title: 'Draft', preset: false, workspace_id: 'workspace' });
  await expect(service.grant(board.id, 'session', 'workspace', {})).rejects.toMatchObject({ kind: 'forbidden' });
  await trust.trust();
  await expect(service.getForSession(board.id, 'session', 'workspace')).rejects.toMatchObject({ kind: 'forbidden' });
  await expect(service.grant(board.id, 'unknown-session', 'workspace', {})).rejects.toMatchObject({ kind: 'forbidden' });
  await service.grant(board.id, 'session', 'workspace', {});
  expect(await open().getForSession(board.id, 'session', 'workspace')).toEqual(board);
  const next = { ...board, title: 'Edited' };
  expect((await service.saveForSession(board.id, 'session', 'workspace', 0, next)).title).toBe('Edited');
  await trust.untrust();
  await expect(open().getForSession(board.id, 'session', 'workspace')).rejects.toMatchObject({ kind: 'forbidden' });
  await expect(service.saveForSession(board.id, 'session', 'workspace', 1, next)).rejects.toMatchObject({ kind: 'forbidden' });
  expect((await service.get(board.id)).revision).toBe(1);
});

it.each(['archiveSession', 'moveSession', 'removeProject', 'disable'] as const)('revokes effective editing when %s changes', async change => {
  const setupResult = await setup();
  const { service, trust } = setupResult;
  const board = await service.create({ title: 'Draft', preset: false, workspace_id: 'workspace' });
  await trust.trust();
  await service.grant(board.id, 'session', 'workspace', {});
  setupResult[change]();
  await expect(service.getForSession(board.id, 'session', 'workspace')).rejects.toThrow();
  await expect(service.saveForSession(board.id, 'session', 'workspace', 0, board)).rejects.toThrow();
});

it('preserves the last working widget on invalid HTML or cancelled edits and acknowledges state saves', async () => {
  const { service, open, trust } = await setup();
  const initial = await service.create({ title: 'Draft', preset: false, workspace_id: 'workspace' });
  const widget = createDashboardWidget('html', 'Custom');
  widget.config.html = '<p>Ready</p>';
  initial.widgets.push(widget);
  const board = await service.save(initial.id, 0, initial);
  const invalid = structuredClone(board);
  invalid.widgets[0]!.config.html = '<script>let =</script>';
  await expect(service.save(board.id, 1, invalid)).rejects.toMatchObject({ kind: 'invalid' });
  expect(await open().get(board.id)).toEqual(board);
  await trust.trust();
  await service.grant(board.id, 'session', 'workspace', {});
  const controller = new AbortController();
  controller.abort();
  await expect(service.saveForSession(board.id, 'session', 'workspace', 1, board, controller.signal)).rejects.toThrow();
  const saved = await service.saveWidgetState(board.id, widget.id, 1, { text: 'persistent', checked: true });
  expect(saved.revision).toBe(2);
  expect((await open().get(board.id)).widgets[0]!.state).toEqual({ text: 'persistent', checked: true });
  expect(saved.widgets[0]!.revision).toBe(board.widgets[0]!.revision);
  await expect(service.saveWidgetState(board.id, widget.id, 2, { text: 'x'.repeat(65536) })).rejects.toMatchObject({ kind: 'invalid' });
  expect((await open().get(board.id)).revision).toBe(2);
});
