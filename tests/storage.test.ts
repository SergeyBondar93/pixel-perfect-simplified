import { describe, expect, it, vi, beforeEach } from 'vitest';
import { resetChromeStorage } from './setup';
import {
  saveBlob,
  getBlob,
  getBlobBuffer,
  deleteBlob,
  loadPageState,
  savePageState,
  fetchBlobFromExtension,
} from '@/lib/storage';
import { createDefaultPageState } from '@/lib/types';
import { arrayBufferToBase64 } from '@/lib/thumbnail';

beforeEach(() => {
  resetChromeStorage();
  vi.mocked(chrome.runtime.sendMessage).mockReset();
});

describe('storage', () => {
  it('saveBlob and getBlob roundtrip', async () => {
    const blob = new Blob([new Uint8Array([1, 2, 3])], { type: 'image/png' });
    await saveBlob('key-1', blob, 'image/png');
    const got = await getBlob('key-1');
    expect(got?.mimeType).toBe('image/png');
    expect(got?.blob).toBeDefined();
  });

  it('getBlob returns undefined for missing key', async () => {
    expect(await getBlob('missing')).toBeUndefined();
  });

  it('getBlobBuffer returns cached buffer on repeat reads', async () => {
    const blob = new Blob([new Uint8Array([4, 5, 6])], { type: 'image/png' });
    await saveBlob('cache-key', blob, 'image/png');
    const first = await getBlobBuffer('cache-key');
    const second = await getBlobBuffer('cache-key');
    expect(first?.mimeType).toBe('image/png');
    expect(first?.data).toBe(second?.data);
  });

  it('deleteBlob removes record', async () => {
    const blob = new Blob(['x'], { type: 'image/png' });
    await saveBlob('del', blob, 'image/png');
    await deleteBlob('del');
    expect(await getBlob('del')).toBeUndefined();
  });

  it('savePageState and loadPageState roundtrip', async () => {
    const state = createDefaultPageState('https://example.com/');
    await savePageState(state);
    const loaded = await loadPageState('https://example.com/');
    expect(loaded?.urlKey).toBe('https://example.com/');
  });

  it('fetchBlobFromExtension returns data from background response', async () => {
    const buf = new Uint8Array([9, 8, 7]).buffer;
    vi.mocked(chrome.runtime.sendMessage).mockResolvedValueOnce({
      dataBase64: arrayBufferToBase64(buf),
      mimeType: 'image/png',
    });
    const result = await fetchBlobFromExtension('blob-key');
    expect(result?.mimeType).toBe('image/png');
    expect(new Uint8Array(result!.data)).toEqual(new Uint8Array([9, 8, 7]));
  });

  it('fetchBlobFromExtension returns null on error response', async () => {
    vi.mocked(chrome.runtime.sendMessage).mockResolvedValueOnce({ error: 'not found' });
    expect(await fetchBlobFromExtension('x')).toBeNull();
  });
});
