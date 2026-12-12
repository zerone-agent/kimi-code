import { readFile } from 'node:fs/promises';
import { join } from 'node:path';

import { writePrivateFile } from '../auth/privateFiles';

export const KNOWLEDGE_STORE_KINDS = ['meetings', 'library', 'references'] as const;
export type KnowledgeStoreKind = (typeof KNOWLEDGE_STORE_KINDS)[number];

const RELATIVE_PATHS: Record<KnowledgeStoreKind, string> = {
  meetings: join('meetings', 'state.json'),
  library: join('knowledge', 'library.json'),
  references: join('knowledge', 'references.json'),
};

export class KnowledgeStore {
  private readonly homeDir: string;

  constructor(homeDir: string) {
    this.homeDir = homeDir;
  }

  private pathFor(kind: KnowledgeStoreKind): string {
    return join(this.homeDir, RELATIVE_PATHS[kind]);
  }

  async read(kind: KnowledgeStoreKind): Promise<unknown> {
    try {
      const raw = await readFile(this.pathFor(kind), 'utf8');
      return JSON.parse(raw) as unknown;
    } catch {
      return null;
    }
  }

  async write(kind: KnowledgeStoreKind, data: unknown): Promise<void> {
    await writePrivateFile(this.pathFor(kind), JSON.stringify(data));
  }
}
