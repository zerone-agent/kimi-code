const draftPrefixes = [
  'kimi-web.draft.securities:',
  'kimi-web.draft-snapshot.securities:',
  'kimi-web.draft-atts.securities:',
  'kimi-web.attachment-draft.securities:',
];

export function orphanWorkbenchDraftKeys(storage: Storage, liveSessionIds: readonly string[]): string[] {
  const live = new Set(liveSessionIds);
  const result: string[] = [];
  for (let index = 0; index < storage.length; index++) {
    const key = storage.key(index);
    const prefix = draftPrefixes.find((item) => key?.startsWith(item));
    if (!key || !prefix) continue;
    const id = key.slice(prefix.length);
    if (/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id) && !live.has(id)) result.push(key);
  }
  return result;
}

export function clearOrphanWorkbenchDrafts(storage: Storage, liveSessionIds: readonly string[]): number {
  const keys = orphanWorkbenchDraftKeys(storage, liveSessionIds);
  for (const key of keys) storage.removeItem(key);
  return keys.length;
}
