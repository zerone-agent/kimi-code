import { describe, expect, it } from 'vitest';
import { libraryUploadMaxSize, readLibraryUpload } from '../src/lib/libraryImport';

describe('library upload import', () => {
  it('rejects files over the size limit', async () => {
    const file = new File([new Uint8Array(libraryUploadMaxSize + 1)], 'big.txt', { type: 'text/plain' });
    await expect(readLibraryUpload(file)).rejects.toThrow(/20 MB/);
  });

  it('reads plain text into body and keeps original file meta', async () => {
    const file = new File(['hello library'], 'note.txt', { type: 'text/plain' });
    const parsed = await readLibraryUpload(file);
    expect(parsed.title).toBe('note');
    expect(parsed.body).toBe('hello library');
    expect(parsed.file.fileName).toBe('note.txt');
    expect(parsed.file.size).toBe(file.size);
    expect(parsed.file.base64.length).toBeGreaterThan(0);
  });
});
