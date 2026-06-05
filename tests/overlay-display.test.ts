import { describe, expect, it } from 'vitest';
import { arrayBufferToDataUrl } from '@/lib/image-data-url';

/**
 * Regression: Google and other strict-CSP pages may block blob: URLs in content scripts.
 * Data URLs must be used for overlay img src.
 */
describe('overlay display regression', () => {
  it('data URL format is valid for img src attribute', () => {
    const pngBytes = new Uint8Array([137, 80, 78, 71]);
    const dataUrl = arrayBufferToDataUrl(pngBytes.buffer, 'image/png');
    expect(dataUrl.startsWith('data:image/png;base64,')).toBe(true);
    const img = document.createElement('img');
    img.src = dataUrl;
    expect(img.getAttribute('src')).toBe(dataUrl);
  });
});
