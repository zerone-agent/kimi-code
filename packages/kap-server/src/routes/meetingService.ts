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

interface CollectionDetail {
  id?: string;
  title?: string | null;
  state?: string;
  minutesMarkdown?: string | null;
  minutesHtml?: string | null;
  revision?: string | number;
  edited?: boolean;
  transcriptText?: string;
  transcriptParts?: Array<{ recordingId?: string; text?: string }>;
  members?: Array<{ id?: string }>;
}

interface RecordingResult {
  id?: string;
  state?: string;
  minutesMarkdown?: string | null;
  minutesHtml?: string | null;
  revision?: string | number;
  [key: string]: unknown;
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
  if (!response.ok) {
    let detail = '';
    try {
      detail = (await response.text()).slice(0, 200);
    } catch {
      detail = '';
    }
    if (response.status === 409) {
      throw new Error(detail ? `upstream_409:${detail}` : 'upstream_409');
    }
    throw new Error(detail ? `upstream_${response.status}:${detail}` : `upstream_${response.status}`);
  }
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
    description: 'List meeting collections from the external meeting recorder service with page pagination',
    tags: ['meeting-service'],
  }, async (req, reply) => {
    await respond(req, reply, async () => {
      const query = req.query as { page?: number; pageSize?: number };
      const page = query.page ?? 1;
      const pageSize = query.pageSize ?? 20;
      const params = new URLSearchParams({
        page: String(page),
        pageSize: String(pageSize),
        state: 'completed',
        utcOffset: '480',
      });
      const response = await upstream(`admin/collections?${params.toString()}`);
      const data = await response.json() as {
        meetings?: unknown[];
        total?: number;
        totalPages?: number;
        page?: number;
        pageSize?: number;
      };
      return {
        meetings: data.meetings ?? [],
        total: data.total,
        totalPages: data.totalPages,
        page: data.page ?? page,
        pageSize: data.pageSize ?? pageSize,
      };
    });
  });
  app.get(listRoute.path, listRoute.options, listRoute.handler as Handler);

  const resultRoute = defineRoute({
    method: 'GET',
    path: '/meeting-service/meetings/:id/result',
    params: meetingServiceIdParamsSchema,
    success: { data: meetingServiceResultSchema },
    errors: { [ErrorCode.VALIDATION_FAILED]: {}, [ErrorCode.INTERNAL_ERROR]: {} },
    description: 'Read the transcript and minutes of one meeting collection',
    tags: ['meeting-service'],
  }, async (req, reply) => {
    await respond(req, reply, async () => {
      const collectionResponse = await upstream(`admin/collections/${encodeURIComponent(idParam(req))}`);
      const collection = await collectionResponse.json() as CollectionDetail;
      const transcriptParts = collection.transcriptParts ?? [];
      const members = collection.members ?? [];
      const recordingId = members[0]?.id;
      let recording: RecordingResult = {};
      if (recordingId) {
        try {
          const recordingResponse = await upstream(`admin/meetings/${encodeURIComponent(recordingId)}/result`);
          recording = await recordingResponse.json() as RecordingResult;
        } catch {
          recording = {};
        }
      }
      const transcriptText = typeof collection.transcriptText === 'string'
        ? collection.transcriptText
        : transcriptParts.map((part) => part.text ?? '').join('\n\n');
      return {
        ...recording,
        id: collection.id ?? recording.id,
        title: collection.title ?? null,
        state: collection.state ?? recording.state,
        minutesMarkdown: collection.minutesMarkdown ?? recording.minutesMarkdown ?? null,
        minutesHtml: collection.minutesHtml ?? recording.minutesHtml ?? null,
        revision: collection.revision ?? recording.revision,
        edited: collection.edited,
        transcriptText,
        transcriptParts,
        members,
        recordingId,
      };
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
      if (params.kind === 'audio') {
        const response = await upstream(`admin/meetings/${encodeURIComponent(params.id)}/audio`);
        const buffer = Buffer.from(await response.arrayBuffer());
        return {
          base64: buffer.toString('base64'),
          media_type: response.headers.get('content-type') ?? 'application/octet-stream',
        };
      }
      return downloadMinutes(params.id);
    });
  });
  app.get(downloadRoute.path, downloadRoute.options, downloadRoute.handler as Handler);
}

async function downloadAsBase64(path: string): Promise<{ base64: string; media_type: string }> {
  const response = await upstream(path);
  const buffer = Buffer.from(await response.arrayBuffer());
  return {
    base64: buffer.toString('base64'),
    media_type: response.headers.get('content-type') ?? 'application/octet-stream',
  };
}

function collectionIdFromUpstream409(message: string): string | null {
  if (!message.includes('collection_minutes_only')) return null;
  const raw = message.replace(/^upstream_409:/, '');
  try {
    const payload = JSON.parse(raw) as { collection?: { id?: string } };
    return typeof payload.collection?.id === 'string' ? payload.collection.id : null;
  } catch {
    return null;
  }
}

async function downloadMinutes(id: string): Promise<{ base64: string; media_type: string }> {
  try {
    return await downloadAsBase64(`admin/meetings/${encodeURIComponent(id)}/minutes.md`);
  } catch (error) {
    const message = error instanceof Error ? error.message : '';
    const collectionId = collectionIdFromUpstream409(message) ?? id;
    try {
      return await downloadAsBase64(`admin/collections/${encodeURIComponent(collectionId)}/minutes.md`);
    } catch {
      const collectionResponse = await upstream(`admin/collections/${encodeURIComponent(collectionId)}`);
      const collection = await collectionResponse.json() as CollectionDetail;
      const markdown = collection.minutesMarkdown ?? '';
      if (!markdown.trim()) throw error;
      return {
        base64: Buffer.from(markdown, 'utf8').toString('base64'),
        media_type: 'text/markdown; charset=utf-8',
      };
    }
  }
}
