export type AssetScope = 'mine' | 'team' | 'local';
export type AssetType = 'meeting' | 'note' | 'report';
export type AssetAccess = 'edit' | 'read';
export type AssetSourceKind = 'meeting' | 'meeting-transcript' | 'artifact' | 'sample' | 'local' | 'upload';

export interface AssetSource {
  kind: AssetSourceKind;
  id: string;
  title: string;
  containerId?: string;
  containerName?: string;
  artifactId?: string;
}

export interface KnowledgeFileMeta {
  fileName: string;
  mediaType: string;
  base64: string;
  size: number;
}

export interface AssetSnapshot {
  version: number;
  title: string;
  body: string;
  scope: AssetScope;
  type: AssetType;
  source: AssetSource | null;
  tags: string[];
  updatedAt: string;
  change: string;
}

export interface KnowledgeAsset {
  id: string;
  title: string;
  body: string;
  scope: AssetScope;
  type: AssetType;
  source: AssetSource | null;
  tags: string[];
  version: number;
  versions: AssetSnapshot[];
  updatedAt: string;
  access: AssetAccess;
  local: boolean;
  file?: KnowledgeFileMeta;
}

export type LibraryFilter = 'all' | 'recent' | 'local';

export interface LibraryState {
  assets: KnowledgeAsset[];
  activeId: string | null;
  filter: LibraryFilter;
  query: string;
  editingId: string | null;
  collapsed: Record<string, boolean>;
}

export type MeetingKind = 'server' | 'demo' | 'import';

export interface MeetingSegment {
  id?: string;
  text: string;
  speaker?: string;
  time?: string;
  startSeconds?: number;
  endSeconds?: number;
  timeSource?: string;
}

export interface MeetingRecordingTime {
  recordedAt?: number;
  endedAt?: number;
  timeTrust?: string;
  interval?: { start: number; end: number };
}

export interface MeetingProcessing {
  attempts?: number;
  retryAt?: number | null;
  failedStage?: string | null;
  lastError?: string | null;
  asrProgress?: number | null;
}

export interface MeetingItem {
  id: string;
  title: string;
  date: string;
  kind: MeetingKind;
  state: string;
  reason?: string;
  status: string;
  segments: MeetingSegment[];
  minutes: string;
  originalText: string;
  actionDone: Record<string, boolean>;
  updatedAt: number;
  reviewed?: boolean;
  reviewKey?: string | null;
  minutesRevision?: number;
  minutesSourceHash?: string | null;
  minutesEdited?: boolean;
  minutesEditedStale?: boolean;
  minutesMarkdown?: string | null;
  minutesHtml?: string | null;
  audioIntegrity?: string;
  captureStatus?: string;
  warning?: string;
  recordingTime?: MeetingRecordingTime;
  processing?: MeetingProcessing;
  transcriptVersionId?: string;
  transcriptSha?: string;
  createdFrom?: 'minutes-title' | 'time';
  revision: string;
  sourceUrl?: string;
  remoteId?: string;
  recordingId?: string;
  sourceFileName?: string;
  sourceFormat?: string;
  savedAssetId?: string;
  transcriptAssetId?: string;
  savedScope?: 'mine' | 'team';
}

export type MeetingPreviewTab = 'minutes' | 'transcript' | 'actions';
export type MeetingServicePhase = 'idle' | 'connecting' | 'syncing' | 'connected' | 'error' | 'paused';

export interface MeetingServiceState {
  baseUrl: string;
  enabled: boolean;
  lastSync: string | null;
}

export interface MeetingsState {
  items: MeetingItem[];
  activeId: string | null;
  previewTab: MeetingPreviewTab;
  service: MeetingServiceState;
}

export interface MeetingAction {
  text: string;
  owner: string;
  due: string;
}

export interface ContainerRef {
  id: string;
  name: string;
  kind?: string;
  artifacts?: Array<{ id: string; title?: string; text?: string; body?: string; updatedAt?: number }>;
}

export interface SharedNoteSnapshot {
  id: string;
  title: string;
  text: string;
  revision: number;
  updatedAt: number;
  libraryAssetId?: string;
  libraryVersion?: number;
  sourceScope?: string;
  sourceTitle?: string;
  sourceKind?: string;
}
