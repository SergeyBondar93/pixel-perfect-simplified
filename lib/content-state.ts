import type { Layer, PageState } from './types';
import { createDefaultPageState, createLayer } from './types';
import type { MessageType } from './types';

/** Messages handled only by background / side panel — content must ignore these. */
export const IGNORED_RUNTIME_MESSAGES = new Set([
  'REQUEST_BLOB',
  'DELETE_BLOB',
  'BLOB_DATA',
  'STATE_CHANGED',
  'LAYER_MOVED',
]);

export function shouldContentHandleMessage(type: MessageType['type']): boolean {
  return !IGNORED_RUNTIME_MESSAGES.has(type);
}

export function patchLayerInState(state: PageState, layerId: string, patch: Partial<Layer>): PageState {
  const idx = state.layers.findIndex((l) => l.id === layerId);
  if (idx === -1) return state;
  const layers = [...state.layers];
  layers[idx] = { ...layers[idx]!, ...patch };
  return { ...state, layers };
}

export function addLayerToState(state: PageState, layer: Layer, urlKey: string): PageState {
  const nextLayer = { ...layer, visible: true };
  return {
    ...state,
    urlKey,
    layers: [...state.layers, nextLayer],
    activeLayerId: nextLayer.id,
    overlayVisible: true,
  };
}

export function removeLayerFromState(state: PageState, layerId: string): PageState {
  const layers = state.layers.filter((l) => l.id !== layerId);
  const activeLayerId =
    state.activeLayerId === layerId ? (layers[0]?.id ?? null) : state.activeLayerId;
  return { ...state, layers, activeLayerId };
}

export function getActiveLayerFromState(state: PageState): Layer | undefined {
  if (!state.activeLayerId) return undefined;
  return state.layers.find((l) => l.id === state.activeLayerId);
}

export { createDefaultPageState, createLayer };
