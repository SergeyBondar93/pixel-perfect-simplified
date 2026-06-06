import { describe, expect, it } from 'vitest';
import { resolveThumbnailClick } from '@/lib/thumbnail-click';
import type { Layer } from '@/lib/types';

function layer(id: string, visible = true): Layer {
  return {
    id,
    name: `${id}.png`,
    blobKey: `blob-${id}`,
    thumbDataUrl: 'data:image/png;base64,abc',
    opacity: 0.5,
    scale: 1,
    x: 0,
    y: 0,
    visible,
    locked: false,
    naturalWidth: 400,
    naturalHeight: 300,
  };
}

describe('resolveThumbnailClick', () => {
  const layers = [layer('a'), layer('b')];

  it('returns null for unknown layer', () => {
    expect(resolveThumbnailClick(layers, 'a', 'missing')).toBeNull();
  });

  it('shows and activates a hidden layer', () => {
    const hidden = [layer('a', false), layer('b')];
    expect(resolveThumbnailClick(hidden, 'b', 'a')).toEqual({
      kind: 'show-and-activate',
      layerId: 'a',
    });
  });

  it('hides the active visible layer', () => {
    expect(resolveThumbnailClick(layers, 'a', 'a')).toEqual({
      kind: 'hide',
      layerId: 'a',
    });
  });

  it('activates another visible layer without hiding it', () => {
    expect(resolveThumbnailClick(layers, 'a', 'b')).toEqual({
      kind: 'activate',
      layerId: 'b',
    });
  });
});
