import { describe, expect, it, vi } from 'vitest';
import { clearOverlayCanvas, loadBufferToCanvas } from '@/lib/overlay-canvas';

describe('overlay-canvas', () => {
  it('loadBufferToCanvas draws bitmap at full resolution', async () => {
    const canvas = document.createElement('canvas');
    const mockBitmap = {
      width: 800,
      height: 600,
      close: vi.fn(),
    } as unknown as ImageBitmap;

    const mockCreate = vi.fn(async () => mockBitmap);
    const drawImage = vi.fn();
    vi.spyOn(canvas, 'getContext').mockReturnValue({
      clearRect: vi.fn(),
      drawImage,
    } as unknown as CanvasRenderingContext2D);

    const result = await loadBufferToCanvas(
      canvas,
      new Uint8Array([1, 2, 3]).buffer,
      'image/png',
      mockCreate,
    );

    expect(result).toEqual({ width: 800, height: 600 });
    expect(canvas.width).toBe(800);
    expect(canvas.height).toBe(600);
    expect(drawImage).toHaveBeenCalledWith(mockBitmap, 0, 0);
    expect(mockBitmap.close).toHaveBeenCalled();
  });

  it('clearOverlayCanvas resets canvas dimensions', () => {
    const canvas = document.createElement('canvas');
    canvas.width = 100;
    canvas.height = 50;
    clearOverlayCanvas(canvas);
    expect(canvas.width).toBe(0);
    expect(canvas.height).toBe(0);
  });

  it('loadBufferToCanvas throws when 2d context missing', async () => {
    const canvas = document.createElement('canvas');
    vi.spyOn(canvas, 'getContext').mockReturnValue(null);
    const mockCreate = vi.fn(async () => ({
      width: 1,
      height: 1,
      close: vi.fn(),
    })) as unknown as typeof createImageBitmap;

    await expect(
      loadBufferToCanvas(canvas, new Uint8Array([1]).buffer, 'image/png', mockCreate),
    ).rejects.toThrow('Canvas 2D context unavailable');
  });
});
