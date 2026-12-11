import { z } from 'zod';

const meetingSegmentSchema = z.object({
  id: z.string().optional(),
  text: z.string(),
  speaker: z.string().optional(),
  time: z.string().optional(),
  startSeconds: z.number().optional(),
  endSeconds: z.number().optional(),
  timeSource: z.string().optional(),
});

export const meetingServiceMeetingSchema = z.object({
  id: z.string(),
  owner: z.string().optional(),
  state: z.string().optional(),
  reason: z.string().optional(),
  bytes: z.number().optional(),
  recorded_at: z.number().optional(),
  ended_at: z.number().optional(),
  time_trust: z.string().optional(),
  completed_at: z.number().nullable().optional(),
  last_error: z.string().nullable().optional(),
  reviewed: z.boolean().optional(),
  transcript: z.string().optional(),
  minutes: z.string().optional(),
  segments: z.array(meetingSegmentSchema).optional(),
  revision: z.union([z.string(), z.number()]).optional(),
});

export const meetingServiceListQuerySchema = z.object({
  before: z.string().optional(),
});

export const meetingServiceListResponseSchema = z.object({
  meetings: z.array(meetingServiceMeetingSchema),
  nextCursor: z.string().nullable().optional(),
});

export const meetingServiceResultSchema = z.object({
  id: z.string().optional(),
  state: z.string().optional(),
  reason: z.string().optional(),
  reviewed: z.boolean().optional(),
  reviewKey: z.string().nullable().optional(),
  minutesMarkdown: z.string().nullable().optional(),
  minutesHtml: z.string().nullable().optional(),
  minutesRevision: z.number().optional(),
  minutesSourceHash: z.string().nullable().optional(),
  minutesEdited: z.boolean().optional(),
  minutesEditedStale: z.boolean().optional(),
  audioIntegrity: z.string().optional(),
  captureStatus: z.string().optional(),
  warning: z.string().optional(),
  recordingTime: z.object({
    recordedAt: z.number().optional(),
    endedAt: z.number().optional(),
    timeTrust: z.string().optional(),
    interval: z.object({ start: z.number(), end: z.number() }).optional(),
  }).optional(),
  processing: z.object({
    attempts: z.number().optional(),
    retryAt: z.number().nullable().optional(),
    failedStage: z.string().nullable().optional(),
    lastError: z.string().nullable().optional(),
    asrProgress: z.number().nullable().optional(),
  }).optional(),
  transcript: z.object({
    versionId: z.string().optional(),
    sha256: z.string().optional(),
    segments: z.array(meetingSegmentSchema).optional(),
    durationSeconds: z.number().optional(),
    recordedAt: z.number().optional(),
    timeTrust: z.string().optional(),
  }).nullable().optional(),
});

export const meetingServiceConnectRequestSchema = z.object({
  base_url: z.string().url(),
  token: z.string().min(1),
});

export const meetingServiceConnectResponseSchema = z.object({
  connected: z.boolean(),
  baseUrl: z.string(),
});

export const meetingServiceDisconnectResponseSchema = z.object({
  disconnected: z.boolean(),
});

export const meetingServiceEditMinutesRequestSchema = z.object({
  markdown: z.string(),
  revision: z.number().int().min(0),
  source_hash: z.string().nullable().optional(),
});

export const meetingServiceEditMinutesResponseSchema = z.object({
  ok: z.boolean(),
  revision: z.number(),
});

export const meetingServiceReviewRequestSchema = z.object({
  review_key: z.string().min(1),
});

export const meetingServiceOkResponseSchema = z.object({
  ok: z.boolean(),
});

export const meetingServiceIdParamsSchema = z.object({
  id: z.string().min(1),
});

export const meetingServiceDownloadParamsSchema = z.object({
  id: z.string().min(1),
  kind: z.enum(['audio', 'minutes']),
});

export const meetingServiceDownloadResponseSchema = z.object({
  base64: z.string(),
  media_type: z.string(),
});
