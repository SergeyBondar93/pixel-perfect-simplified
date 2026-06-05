import { describe, expect, it } from 'vitest';
import type { Layer } from '@/lib/types';
import {
  buildOverlayImageStyles,
  centerLayer,
  clampLayerToViewport,
  fitLayerToViewportWidth,
  getLayerBox,
  resetLayerInViewport,
} from '@/lib/overlay-geometry';

function makeLayer(overrides: Partial<Layer> = {}): Layer {
  return {
    id: '1',
    name: 'test.png',
    blobKey: 'b1',
    thumbDataUrl: 'data:image/png;base64,abc',
    opacity: 0.5,
    scale: 1,
    x: 100,
    y: 50,
    visible: true,
    locked: false,
    naturalWidth: 400,
    naturalHeight: 800,
    ...overrides,
  };
}

describe('overlay-geometry', () => {
  it('getLayerBox scales dimensions', () => {
    expect(getLayerBox(makeLayer({ scale: 2 }))).toEqual({
      x: 100, y: 50, width: 800, height: 1600,
    });
  });

  it('centerLayer centers in viewport', () => {
    expect(centerLayer(400, 200, 1, 1000, 800)).toEqual({ x: 300, y: 300 });
  });

  it('clampLayerToViewport allows negative y for tall centered images', () => {
    const clamped = clampLayerToViewport(
      { x: 300, y: -600, width: 400, height: 2000 },
      1000,
      800,
      80,
    );
    expect(clamped.y).toBe(-600);
  });

  it('buildOverlayImageStyles uses native size + transform scale', () => {
    const styles = buildOverlayImageStyles(makeLayer({ scale: 2 }), true, false);
    expect(styles.width).toBe('400px');
    expect(styles.height).toBe('800px');
    expect(styles.transform).toBe('scale(2)');
    expect(styles.transformOrigin).toBe('top left');
  });

  it('buildOverlayImageStyles respects visibility flags', () => {
    expect(buildOverlayImageStyles(makeLayer(), false, false).display).toBe('none');
    expect(buildOverlayImageStyles(makeLayer(), true, true).pointerEvents).toBe('none');
    expect(buildOverlayImageStyles(makeLayer({ locked: true }), true, false).cursor).toBe('default');
  });

  it('fitLayerToViewportWidth scales to viewport width', () => {
    const patch = fitLayerToViewportWidth(makeLayer(), 1200, 900);
    expect(patch.scale).toBe(3);
    expect(patch.x).toBe(0);
    expect(patch.y).toBe((900 - 800 * 3) / 2);
  });

  it('resetLayerInViewport centers and clamps', () => {
    const patch = resetLayerInViewport(makeLayer({ x: -999, y: -999 }), 1000, 800);
    expect(patch.scale).toBe(1);
    expect(patch.x).toBeGreaterThanOrEqual(0);
    expect(patch.y).toBeDefined();
  });
});
