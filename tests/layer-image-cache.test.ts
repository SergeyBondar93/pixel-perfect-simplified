import { describe, expect, it, vi } from 'vitest';
import {
  decodeAndCacheLayerImage,
  drawCachedLayerImage,
  evictLayerImageCache,
  hasCachedLayerImage,
  prefetchLayerImage,
} from '@/lib/layer-image-cache';

describe('layer-image-cache', () => {
  it('drawCachedLayerImage returns null on cache miss', () => {
    const canvas = document.createElement('canvas');
    expect(drawCachedLayerImage(canvas, 'missing')).toBeNull();
    expect(hasCachedLayerImage('missing')).toBe(false);
  });

  it('decodeAndCacheLayerImage stores bitmap for instant redraw', async () => {
    const canvas = document.createElement('canvas');
    const mockBitmap = {
      width: 400,
      height: 300,
      close: vi.fn(),
    } as unknown as ImageBitmap;

    const mockCreate = vi.fn(async () => mockBitmap);
    const drawImage = vi.fn();
    vi.spyOn(canvas, 'getContext').mockReturnValue({
      clearRect: vi.fn(),
      drawImage,
    } as unknown as CanvasRenderingContext2D);

    const decoded = await decodeAndCacheLayerImage(
      'blob-1',
      new Uint8Array([1, 2, 3]).buffer,
      'image/png',
      mockCreate,
    );
    expect(decoded).toEqual({ width: 400, height: 300 });
    expect(hasCachedLayerImage('blob-1')).toBe(true);

    const redrawn = drawCachedLayerImage(canvas, 'blob-1');
    expect(redrawn).toEqual({ width: 400, height: 300 });
    expect(drawImage).toHaveBeenCalledWith(mockBitmap, 0, 0);
    expect(mockBitmap.close).not.toHaveBeenCalled();
  });

  it('evictLayerImageCache closes and removes bitmap', async () => {
    const mockBitmap = {
      width: 10,
      height: 10,
      close: vi.fn(),
    } as unknown as ImageBitmap;
    const mockCreate = vi.fn(async () => mockBitmap);

    await decodeAndCacheLayerImage('blob-2', new Uint8Array([1]).buffer, 'image/png', mockCreate);
    evictLayerImageCache('blob-2');

    expect(mockBitmap.close).toHaveBeenCalled();
    expect(hasCachedLayerImage('blob-2')).toBe(false);
  });

  it('prefetchLayerImage skips fetch when already cached', async () => {
    const mockBitmap = {
      width: 10,
      height: 10,
      close: vi.fn(),
    } as unknown as ImageBitmap;
    await decodeAndCacheLayerImage('blob-3', new Uint8Array([1]).buffer, 'image/png', vi.fn(async () => mockBitmap));

    const fetch = vi.fn();
    prefetchLayerImage('blob-3', fetch);
    await Promise.resolve();
    expect(fetch).not.toHaveBeenCalled();
  });
});
