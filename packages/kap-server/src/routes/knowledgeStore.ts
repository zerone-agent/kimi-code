import { errEnvelope, okEnvelope } from '../envelope';
import { defineRoute } from '../middleware/defineRoute';
import { ErrorCode } from '../protocol/error-codes';
import {
  knowledgeStoreParamsSchema,
  knowledgeStoreReadResponseSchema,
  knowledgeStoreWriteRequestSchema,
  knowledgeStoreWriteResponseSchema,
} from '../protocol/rest-knowledge-store';
import type { KnowledgeStore } from '../services/knowledge/knowledgeStore';
import { EDITABLE_FILE_MAX_BYTES } from '../services/writableHostFiles';

interface Handler {
  (req: { id: string; body?: unknown; params?: unknown }, reply: { send(payload: unknown): unknown }): Promise<void> | void;
}

interface RouteHost {
  get(path: string, options: unknown, handler: Handler): unknown;
  put(path: string, options: unknown, handler: Handler): unknown;
}

export function registerKnowledgeStoreRoutes(app: RouteHost, store: KnowledgeStore): void {
  const readRoute = defineRoute(
    {
      method: 'GET',
      path: '/knowledge-store/:kind',
      params: knowledgeStoreParamsSchema,
      success: { data: knowledgeStoreReadResponseSchema },
      errors: { [ErrorCode.INTERNAL_ERROR]: {} },
      description: 'Read a locally persisted meeting or knowledge dataset from the Kimi home directory',
      tags: ['knowledge-store'],
    },
    async (req, reply) => {
      try {
        reply.send(okEnvelope({ data: await store.read(req.params.kind) }, req.id));
      } catch (error) {
        reply.send(errEnvelope(ErrorCode.INTERNAL_ERROR, error instanceof Error ? error.message : 'read_failed', req.id));
      }
    },
  );
  app.get(readRoute.path, readRoute.options, readRoute.handler as Handler);

  const writeRoute = defineRoute(
    {
      method: 'PUT',
      path: '/knowledge-store/:kind',
      params: knowledgeStoreParamsSchema,
      body: knowledgeStoreWriteRequestSchema,
      success: { data: knowledgeStoreWriteResponseSchema },
      errors: { [ErrorCode.VALIDATION_FAILED]: {}, [ErrorCode.INTERNAL_ERROR]: {} },
      description: 'Persist a meeting or knowledge dataset to the Kimi home directory',
      tags: ['knowledge-store'],
    },
    async (req, reply) => {
      try {
        await store.write(req.params.kind, req.body.value);
        reply.send(okEnvelope({ ok: true }, req.id));
      } catch (error) {
        reply.send(errEnvelope(ErrorCode.INTERNAL_ERROR, error instanceof Error ? error.message : 'write_failed', req.id));
      }
    },
  );
  app.put(
    writeRoute.path,
    { ...writeRoute.options, bodyLimit: EDITABLE_FILE_MAX_BYTES },
    writeRoute.handler as Handler,
  );
}
