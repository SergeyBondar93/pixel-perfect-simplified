import { describe, expect, it, vi } from 'vitest';
import {
  createDefaultPageState,
  createLayer,
  DEFAULT_OPACITY,
  DEFAULT_SCALE,
} from '@/lib/types';

describe('types', () => {
  it('createDefaultPageState sets defaults', () => {
    const s = createDefaultPageState('https://example.com/');
    expect(s.urlKey).toBe('https://example.com/');
    expect(s.layers).toEqual([]);
    expect(s.activeLayerId).toBeNull();
    expect(s.overlayVisible).toBe(true);
    expect(s.clickThrough).toBe(false);
  });

  it('createLayer centers and clamps tall images in viewport', () => {
    vi.stubGlobal('crypto', { randomUUID: () => 'uuid-1' });
    const layer = createLayer('a.png', 'blob-1', 'thumb', 400, 2000, 1000, 800);
    expect(layer.opacity).toBe(DEFAULT_OPACITY);
    expect(layer.scale).toBe(DEFAULT_SCALE);
    expect(layer.naturalWidth).toBe(400);
    expect(layer.naturalHeight).toBe(2000);
    // Tall image centered: y may be negative
    expect(layer.y).toBeLessThan(0);
    expect(layer.x).toBe(300);
  });

  it('createLayer centers small image', () => {
    vi.stubGlobal('crypto', { randomUUID: () => 'uuid-2' });
    const layer = createLayer('b.png', 'blob-2', 'thumb', 200, 100, 1000, 800);
    expect(layer.x).toBe(400);
    expect(layer.y).toBe(350);
  });
});
