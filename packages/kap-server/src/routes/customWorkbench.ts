import {
  CustomWorkbenchError,
  customWorkbenchPresetSchema,
  ICustomWorkbench,
  IProjectService,
  ISessionManager,
  isVisibleToClient,
  visibilityClientKind,
  type Scope,
} from '@moonshot-ai/agent-core-v2';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import { z } from 'zod';
import { okEnvelope } from '../envelope';
import { callerClientKind } from '../lib/requestClientKind';
import { workspaceIdParamSchema } from '../protocol/rest-workspace';

const path = '/workspaces/:workspace_id/custom-workbench';
const firstParty = { schema: { hide: true } };
const actionBody = z.discriminatedUnion('action', [
  z.strictObject({ action: z.literal('derive'), preset: customWorkbenchPresetSchema.optional(), source: z.strictObject({ project_id: z.string().min(1), revision: z.number().int().positive() }).optional() }),
  z.strictObject({ action: z.literal('bind_editor'), session_id: z.string().min(1) }),
  z.strictObject({ action: z.literal('enable'), expected_revision: z.number().int().positive() }),
]);

export function registerCustomWorkbenchRoutes(app: FastifyInstance, core: Scope): void {
  const service = () => core.accessor.get(ICustomWorkbench);
  async function resolveProject(request: FastifyRequest) {
    const parsed = workspaceIdParamSchema.safeParse(request.params);
    if (!parsed.success) return undefined;
    const project = await core.accessor.get(IProjectService).get(parsed.data.workspace_id);
    const visibility = visibilityClientKind(callerClientKind(core, request.headers));
    if (!project || !isVisibleToClient(project.visibility, visibility) || !await service().available(project.id)) return undefined;
    return { project, visibility };
  }

  app.get(path, firstParty, async (request, reply) => {
    const target = await resolveProject(request);
    if (!target) return reply.code(404).send({ message: 'Custom workbench unavailable' });
    return reply.send(okEnvelope(await service().view(target.project.id), request.id));
  });

  app.post(path, firstParty, async (request, reply) => {
    const target = await resolveProject(request);
    if (!target) return reply.code(404).send({ message: 'Custom workbench unavailable' });
    const parsed = actionBody.safeParse(request.body);
    if (!parsed.success) return reply.code(400).send({ message: parsed.error.message });
    const { project, visibility } = target;
    const action = parsed.data;
    try {
      switch (action.action) {
        case 'derive': {
          if (action.source) {
            const source = await core.accessor.get(IProjectService).get(action.source.project_id);
            if (!source || !isVisibleToClient(source.visibility, visibility)) {
              return await reply.code(404).send({ message: 'Source workbench unavailable' });
            }
          }
          await service().derive(project.id, action.preset, action.source);
          break;
        }
        case 'bind_editor': {
          const session = await core.accessor.get(ISessionManager).status(action.session_id);
          if (!session || session.projectId !== project.id || !isVisibleToClient(session.visibility, visibility)) {
            return await reply.code(404).send({ message: 'Authoring session unavailable' });
          }
          await service().bindEditor(project.id, session.id);
          break;
        }
        case 'enable':
          await service().enable(project.id, action.expected_revision);
          break;
      }
      return await reply.send(okEnvelope(await service().view(project.id), request.id));
    } catch (error) {
      if (!(error instanceof CustomWorkbenchError)) throw error;
      const status = error.kind === 'conflict' ? 409 : error.kind === 'invalid' ? 400 : 404;
      return reply.code(status).send({ message: error.message });
    }
  });

  app.post(path + '/records', firstParty, async (request, reply) => {
    const target = await resolveProject(request);
    if (!target) return reply.code(404).send({ message: 'Custom workbench unavailable' });
    const input = z.strictObject({
      session_id: z.string().min(1),
      revision: z.number().int().positive(),
      tool_id: z.string().max(50),
      write: z.strictObject({ request_id: z.uuid(), values: z.record(z.string().max(50), z.string().max(4000)) }).optional(),
    }).safeParse(request.body);
    if (!input.success) return reply.code(400).send({ message: input.error.message });
    const { project, visibility } = target;
    const session = await core.accessor.get(ISessionManager).status(input.data.session_id);
    if (!session || session.projectId !== project.id || !isVisibleToClient(session.visibility, visibility)) {
      return reply.code(404).send({ message: 'Project session unavailable' });
    }
    try {
      const write = input.data.write;
      const records = await service().run(project.id, {
        sessionId: session.id, revision: input.data.revision, toolId: input.data.tool_id,
        ...(write ? { values: write.values, trace: { turnId: -1, toolCallId: write.request_id } } : {}),
      }, undefined, write ? 'read-write' : 'read');
      return await reply.send(okEnvelope(records, request.id));
    } catch (error) {
      if (!(error instanceof CustomWorkbenchError)) throw error;
      return reply.code(error.kind === 'conflict' ? 409 : 400).send({ message: error.message });
    }
  });

}
