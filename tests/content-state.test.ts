import { describe, expect, it } from 'vitest';
import type { Layer, PageState } from '@/lib/types';
import { createDefaultPageState } from '@/lib/types';
import {
  addLayerToState,
  getActiveLayerFromState,
  patchLayerInState,
  removeLayerFromState,
  shouldContentHandleMessage,
} from '@/lib/content-state';

const layerA: Layer = {
  id: 'a', name: 'a.png', blobKey: 'k1', thumbDataUrl: 't1',
  opacity: 0.5, scale: 1, x: 0, y: 0, visible: true, locked: false,
  naturalWidth: 100, naturalHeight: 100,
};
const layerB: Layer = { ...layerA, id: 'b', blobKey: 'k2', name: 'b.png' };

describe('content-state', () => {
  it('shouldContentHandleMessage filters runtime-only types', () => {
    expect(shouldContentHandleMessage('ADD_LAYER')).toBe(true);
    expect(shouldContentHandleMessage('REQUEST_BLOB')).toBe(false);
    expect(shouldContentHandleMessage('STATE_CHANGED')).toBe(false);
  });

  it('patchLayerInState updates one layer', () => {
    const state: PageState = { ...createDefaultPageState('u'), layers: [layerA], activeLayerId: 'a' };
    const next = patchLayerInState(state, 'a', { opacity: 0.9 });
    expect(next.layers[0]!.opacity).toBe(0.9);
  });

  it('addLayerToState appends and activates', () => {
    const state = createDefaultPageState('u');
    const next = addLayerToState(state, layerA, 'u');
    expect(next.layers).toHaveLength(1);
    expect(next.activeLayerId).toBe('a');
    expect(next.layers[0]!.visible).toBe(true);
    expect(next.overlayVisible).toBe(true);
  });

  it('addLayerToState forces visible and shows overlay even when hidden', () => {
    const hidden = { ...layerA, visible: false };
    const state: PageState = {
      ...createDefaultPageState('u'),
      layers: [hidden],
      activeLayerId: 'a',
      overlayVisible: false,
    };
    const next = addLayerToState(state, layerB, 'u');
    expect(next.layers[1]!.visible).toBe(true);
    expect(next.activeLayerId).toBe('b');
    expect(next.overlayVisible).toBe(true);
  });

  it('removeLayerFromState removes and reassigns active', () => {
    const state: PageState = {
      ...createDefaultPageState('u'),
      layers: [layerA, layerB],
      activeLayerId: 'a',
    };
    const next = removeLayerFromState(state, 'a');
    expect(next.layers).toHaveLength(1);
    expect(next.activeLayerId).toBe('b');
  });

  it('getActiveLayerFromState returns active layer', () => {
    const state: PageState = { ...createDefaultPageState('u'), layers: [layerA], activeLayerId: 'a' };
    expect(getActiveLayerFromState(state)?.id).toBe('a');
  });
});
