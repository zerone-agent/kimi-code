import { errEnvelope, okEnvelope } from '../envelope';
import { defineRoute } from '../middleware/defineRoute';
import { ErrorCode } from '../protocol/error-codes';
import {
  meetingServiceConnectRequestSchema,
  meetingServiceConnectResponseSchema,
  meetingServiceDisconnectResponseSchema,
  meetingServiceDownloadParamsSchema,
  meetingServiceDownloadResponseSchema,
  meetingServiceEditMinutesRequestSchema,
  meetingServiceEditMinutesResponseSchema,
  meetingServiceIdParamsSchema,
  meetingServiceListQuerySchema,
  meetingServiceListResponseSchema,
  meetingServiceOkResponseSchema,
  meetingServiceResultSchema,
  meetingServiceReviewRequestSchema,
} from '../protocol/rest-meeting-service';

let session: { baseUrl: string; token: string } | null = null;

interface Handler {
  (req: {
    id: string;
    body?: unknown;
    query?: unknown;
    params?: unknown;
  }, reply: { send(payload: unknown): unknown }): Promise<void> | void;
}

interface RouteHost {
  get(path: string, options: unknown, handler: Handler): unknown;
  post(path: string, options: unknown, handler: Handler): unknown;
  put(path: string, options: unknown, handler: Handler): unknown;
  delete(path: string, options: unknown, handler: Handler): unknown;
}

function normalizeBaseUrl(value: string): string {
  return value.endsWith('/') ? value : `${value}/`;
}

function joinedUrl(baseUrl: string, path: string): string {
  return `${normalizeBaseUrl(baseUrl)}${path.replace(/^\//, '')}`;
}

function requestHeaders(token: string, hasBody: boolean): Headers {
  const headers = new Headers();
  headers.set('Authorization', `Bearer ${token}`);
  if (hasBody) headers.set('Content-Type', 'application/json');
  return headers;
}

async function upstream(path: string, options: RequestInit = {}): Promise<Response> {
  if (!session) throw new Error('not_connected');
  const response = await fetch(joinedUrl(session.baseUrl, path), {
    ...options,
    cache: 'no-store',
    headers: requestHeaders(session.token, options.body !== undefined),
  } as RequestInit);
  if (!response.ok) throw new Error(`upstream_${response.status}`);
  return response;
}

function fail(req: { id: string }, reply: { send(payload: unknown): unknown }, error: unknown): void {
  const message = error instanceof Error ? error.message : 'upstream_failed';
  const code = message === 'not_connected' ? ErrorCode.VALIDATION_FAILED : ErrorCode.INTERNAL_ERROR;
  reply.send(errEnvelope(code, message, req.id));
}

async function respond<T>(
  req: { id: string },
  reply: { send(payload: unknown): unknown },
  run: () => Promise<T>,
): Promise<void> {
  try {
    reply.send(okEnvelope(await run(), req.id));
  } catch (error) {
    fail(req, reply, error);
  }
}

function idParam(req: { params?: unknown }): string {
  const params = req.params as { id?: string } | undefined;
  return params?.id ?? '';
}

export function registerMeetingServiceRoutes(app: RouteHost): void {
  const connectRoute = defineRoute({
    method: 'POST',
    path: '/meeting-service/connect',
    body: meetingServiceConnectRequestSchema,
    success: { data: meetingServiceConnectResponseSchema },
    errors: { [ErrorCode.VALIDATION_FAILED]: {}, [ErrorCode.INTERNAL_ERROR]: {} },
    description: 'Connect to the external meeting recorder service with an admin bearer token',
    tags: ['meeting-service'],
  }, async (req, reply) => {
    await respond(req, reply, async () => {
      const baseUrl = normalizeBaseUrl(req.body.base_url);
      await fetch(joinedUrl(baseUrl, 'admin/meetings'), {
        headers: { Authorization: `Bearer ${req.body.token}` },
        cache: 'no-store',
      } as RequestInit).then((response) => {
        if (!response.ok) throw new Error(`upstream_${response.status}`);
      });
      session = { baseUrl, token: req.body.token };
      return { connected: true, baseUrl };
    });
  });
  app.post(connectRoute.path, connectRoute.options, connectRoute.handler as Handler);

  const disconnectRoute = defineRoute({
    method: 'POST',
    path: '/meeting-service/disconnect',
    success: { data: meetingServiceDisconnectResponseSchema },
    errors: { [ErrorCode.INTERNAL_ERROR]: {} },
    description: 'Disconnect from the meeting recorder service and clear the in-memory token',
    tags: ['meeting-service'],
  }, async (req, reply) => {
    session = null;
    reply.send(okEnvelope({ disconnected: true }, req.id));
  });
  app.post(disconnectRoute.path, disconnectRoute.options, disconnectRoute.handler as Handler);

  const listRoute = defineRoute({
    method: 'GET',
    path: '/meeting-service/meetings',
    querystring: meetingServiceListQuerySchema,
    success: { data: meetingServiceListResponseSchema },
    errors: { [ErrorCode.VALIDATION_FAILED]: {}, [ErrorCode.INTERNAL_ERROR]: {} },
    description: 'List meetings from the external meeting recorder service with cursor pagination',
    tags: ['meeting-service'],
  }, async (req, reply) => {
    await respond(req, reply, async () => {
      const before = (req.query as { before?: string }).before;
      const suffix = before ? `admin/meetings?before=${encodeURIComponent(before)}` : 'admin/meetings';
      const response = await upstream(suffix);
      const data = await response.json() as { meetings?: unknown[]; nextCursor?: string | null };
      return { meetings: data.meetings ?? [], nextCursor: data.nextCursor ?? null };
    });
  });
  app.get(listRoute.path, listRoute.options, listRoute.handler as Handler);

  const resultRoute = defineRoute({
    method: 'GET',
    path: '/meeting-service/meetings/:id/result',
    params: meetingServiceIdParamsSchema,
    success: { data: meetingServiceResultSchema },
    errors: { [ErrorCode.VALIDATION_FAILED]: {}, [ErrorCode.INTERNAL_ERROR]: {} },
    description: 'Read the transcript and minutes of one meeting',
    tags: ['meeting-service'],
  }, async (req, reply) => {
    await respond(req, reply, async () => {
      const response = await upstream(`admin/meetings/${encodeURIComponent(idParam(req))}/result`);
      return await response.json() as unknown;
    });
  });
  app.get(resultRoute.path, resultRoute.options, resultRoute.handler as Handler);

  const minutesRoute = defineRoute({
    method: 'PUT',
    path: '/meeting-service/meetings/:id/minutes',
    params: meetingServiceIdParamsSchema,
    body: meetingServiceEditMinutesRequestSchema,
    success: { data: meetingServiceEditMinutesResponseSchema },
    errors: { [ErrorCode.VALIDATION_FAILED]: {}, [ErrorCode.INTERNAL_ERROR]: {} },
    description: 'Edit the minutes markdown of a meeting with optimistic locking',
    tags: ['meeting-service'],
  }, async (req, reply) => {
    await respond(req, reply, async () => {
      const body = req.body as { markdown: string; revision: number; source_hash: string | null };
      const response = await upstream(`admin/meetings/${encodeURIComponent(idParam(req))}/minutes`, {
        method: 'PUT',
        body: JSON.stringify({ markdown: body.markdown, revision: body.revision, sourceHash: body.source_hash }),
      });
      return await response.json() as { ok: boolean; revision: number };
    });
  });
  app.put(minutesRoute.path, minutesRoute.options, minutesRoute.handler as Handler);

  const reviewRoute = defineRoute({
    method: 'POST',
    path: '/meeting-service/meetings/:id/review',
    params: meetingServiceIdParamsSchema,
    body: meetingServiceReviewRequestSchema,
    success: { data: meetingServiceOkResponseSchema },
    errors: { [ErrorCode.VALIDATION_FAILED]: {}, [ErrorCode.INTERNAL_ERROR]: {} },
    description: 'Mark a meeting minutes as reviewed',
    tags: ['meeting-service'],
  }, async (req, reply) => {
    await respond(req, reply, async () => {
      const body = req.body as { review_key: string };
      await upstream(`admin/meetings/${encodeURIComponent(idParam(req))}/review`, {
        method: 'POST',
        body: JSON.stringify({ reviewKey: body.review_key }),
      });
      return { ok: true };
    });
  });
  app.post(reviewRoute.path, reviewRoute.options, reviewRoute.handler as Handler);

  const deleteRoute = defineRoute({
    method: 'DELETE',
    path: '/meeting-service/meetings/:id',
    params: meetingServiceIdParamsSchema,
    success: { data: meetingServiceOkResponseSchema },
    errors: { [ErrorCode.VALIDATION_FAILED]: {}, [ErrorCode.INTERNAL_ERROR]: {} },
    description: 'Delete a remote meeting with its recording, transcript and minutes',
    tags: ['meeting-service'],
  }, async (req, reply) => {
    await respond(req, reply, async () => {
      await upstream(`admin/meetings/${encodeURIComponent(idParam(req))}`, { method: 'DELETE' });
      return { ok: true };
    });
  });
  app.delete(deleteRoute.path, deleteRoute.options, deleteRoute.handler as Handler);

  const retryRoute = defineRoute({
    method: 'POST',
    path: '/meeting-service/meetings/:id/retry',
    params: meetingServiceIdParamsSchema,
    success: { data: meetingServiceOkResponseSchema },
    errors: { [ErrorCode.VALIDATION_FAILED]: {}, [ErrorCode.INTERNAL_ERROR]: {} },
    description: 'Retry processing a failed meeting',
    tags: ['meeting-service'],
  }, async (req, reply) => {
    await respond(req, reply, async () => {
      await upstream(`admin/meetings/${encodeURIComponent(idParam(req))}/retry`, { method: 'POST' });
      return { ok: true };
    });
  });
  app.post(retryRoute.path, retryRoute.options, retryRoute.handler as Handler);

  const downloadRoute = defineRoute({
    method: 'GET',
    path: '/meeting-service/meetings/:id/download/:kind',
    params: meetingServiceDownloadParamsSchema,
    success: { data: meetingServiceDownloadResponseSchema },
    errors: { [ErrorCode.VALIDATION_FAILED]: {}, [ErrorCode.INTERNAL_ERROR]: {} },
    description: 'Download a meeting audio recording or minutes markdown as base64',
    tags: ['meeting-service'],
  }, async (req, reply) => {
    await respond(req, reply, async () => {
      const params = req.params as { id: string; kind: string };
      const suffix = params.kind === 'audio' ? 'audio' : 'minutes.md';
      const response = await upstream(`admin/meetings/${encodeURIComponent(params.id)}/${suffix}`);
      const buffer = Buffer.from(await response.arrayBuffer());
      return {
        base64: buffer.toString('base64'),
        media_type: response.headers.get('content-type') ?? 'application/octet-stream',
      };
    });
  });
  app.get(downloadRoute.path, downloadRoute.options, downloadRoute.handler as Handler);
}
