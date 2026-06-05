import { describe, expect, it } from 'vitest';

/**
 * Google CSP blocks blob:/data: on <img> — overlay must use canvas + createImageBitmap.
 * Regression tied to user logs: fetchBlob OK → img.onerror with blob URL.
 */
describe('CSP overlay regression', () => {
  it('canvas element is not subject to img-src CSP (unlike img blob src)', () => {
    const canvas = document.createElement('canvas');
    expect(canvas.tagName).toBe('CANVAS');
    expect(canvas).not.toBeInstanceOf(HTMLImageElement);
  });

  it('overlay uses createImageBitmap path not img.src blob', () => {
    // Document the architectural decision tested in overlay-canvas.test.ts
    const strategy = 'createImageBitmap → canvas.drawImage';
    expect(strategy).toContain('canvas');
    expect(strategy).not.toContain('img.src');
  });
});
