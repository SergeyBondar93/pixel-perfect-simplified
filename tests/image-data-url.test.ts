import { describe, expect, it } from 'vitest';
import { arrayBufferToDataUrl, normalizeArrayBuffer } from '@/lib/image-data-url';

describe('image-data-url', () => {
  it('arrayBufferToDataUrl encodes mime', () => {
    const buf = new Uint8Array([137, 80, 78, 71]).buffer;
    const url = arrayBufferToDataUrl(buf, 'image/png');
    expect(url.startsWith('data:image/png;base64,')).toBe(true);
  });

  it('normalizeArrayBuffer passes through ArrayBuffer', () => {
    const buf = new Uint8Array([1, 2]).buffer;
    expect(normalizeArrayBuffer(buf)).toBe(buf);
  });

  it('normalizeArrayBuffer converts plain object from structured clone', () => {
    const buf = new Uint8Array([5, 6, 7]).buffer;
    const obj = Object.fromEntries(new Uint8Array(buf).entries());
    const normalized = new Uint8Array(normalizeArrayBuffer(obj as unknown as Record<string, number>));
    expect([...normalized]).toEqual([5, 6, 7]);
  });
});
