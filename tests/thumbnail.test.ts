import { describe, expect, it } from 'vitest';
import {
  isImageFile,
  resolveImageMimeType,
  arrayBufferToBase64,
  base64ToArrayBuffer,
} from '@/lib/thumbnail';

describe('thumbnail utils', () => {
  it('isImageFile accepts mime type', () => {
    expect(isImageFile(new File([''], 'a.bin', { type: 'image/png' }))).toBe(true);
  });

  it('isImageFile accepts extension when mime empty', () => {
    expect(isImageFile(new File([''], 'design.PNG', { type: '' }))).toBe(true);
    expect(isImageFile(new File([''], 'page.webp', { type: '' }))).toBe(true);
  });

  it('isImageFile rejects non-images', () => {
    expect(isImageFile(new File([''], 'doc.pdf', { type: 'application/pdf' }))).toBe(false);
    expect(isImageFile(new File([''], 'readme.txt', { type: '' }))).toBe(false);
  });

  it('resolveImageMimeType from type or extension', () => {
    expect(resolveImageMimeType(new File([''], 'a.png', { type: 'image/png' }))).toBe('image/png');
    expect(resolveImageMimeType(new File([''], 'a.jpg', { type: '' }))).toBe('image/jpeg');
    expect(resolveImageMimeType(new File([''], 'a.unknown', { type: '' }))).toBe('image/png');
  });

  it('base64 roundtrip', () => {
    const buf = new Uint8Array([1, 2, 3, 255]).buffer;
    const b64 = arrayBufferToBase64(buf);
    const back = new Uint8Array(base64ToArrayBuffer(b64));
    expect([...back]).toEqual([1, 2, 3, 255]);
  });
});
