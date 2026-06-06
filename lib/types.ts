import { clampLayerToViewport, centerLayer } from './overlay-geometry';

export interface Layer {
  id: string;
  name: string;
  blobKey: string;
  thumbDataUrl: string;
  opacity: number;
  scale: number;
  x: number;
  y: number;
  visible: boolean;
  locked: boolean;
  naturalWidth: number;
  naturalHeight: number;
}

export interface PageState {
  urlKey: string;
  activeLayerId: string | null;
  layers: Layer[];
  overlayVisible: boolean;
  clickThrough: boolean;
}

export interface GlobalSettings {
  overlayVisible: boolean;
  clickThrough: boolean;
}

export const DEFAULT_OPACITY = 0.5;
export const DEFAULT_SCALE = 1;

export function createDefaultPageState(urlKey: string): PageState {
  return {
    urlKey,
    activeLayerId: null,
    layers: [],
    overlayVisible: true,
    clickThrough: false,
  };
}

export function createLayer(
  name: string,
  blobKey: string,
  thumbDataUrl: string,
  naturalWidth: number,
  naturalHeight: number,
  viewportWidth: number,
  viewportHeight: number,
): Layer {
  const scale = DEFAULT_SCALE;
  const w = naturalWidth * scale;
  const h = naturalHeight * scale;
  const raw = centerLayer(naturalWidth, naturalHeight, scale, viewportWidth, viewportHeight);
  const { x, y } = clampLayerToViewport(
    { x: raw.x, y: raw.y, width: w, height: h },
    viewportWidth,
    viewportHeight,
  );
  return {
    id: crypto.randomUUID(),
    name,
    blobKey,
    thumbDataUrl,
    opacity: DEFAULT_OPACITY,
    scale,
    x,
    y,
    visible: true,
    locked: false,
    naturalWidth,
    naturalHeight,
  };
}

export type MessageType =
  | { type: 'GET_STATE' }
  | { type: 'SET_STATE'; state: PageState }
  | { type: 'UPDATE_LAYER'; layerId: string; patch: Partial<Layer> }
  | { type: 'SET_ACTIVE_LAYER'; layerId: string | null; patch?: Partial<Layer> }
  | { type: 'ADD_LAYER'; layer: Layer }
  | { type: 'REMOVE_LAYER'; layerId: string }
  | { type: 'LAYER_MOVED'; layerId: string; x: number; y: number }
  | { type: 'STATE_CHANGED'; state: PageState }
  | { type: 'GET_VIEWPORT' }
  | { type: 'VIEWPORT'; width: number; height: number }
  | { type: 'REQUEST_BLOB'; blobKey: string }
  | { type: 'DELETE_BLOB'; blobKey: string }
  | { type: 'BLOB_DATA'; blobKey: string; data: ArrayBuffer; mimeType: string }
  | { type: 'TOGGLE_OVERLAY'; visible: boolean }
  | { type: 'TOGGLE_CLICK_THROUGH'; enabled: boolean }
  | { type: 'FIT_WIDTH'; layerId: string }
  | { type: 'RESET_POSITION'; layerId: string }
  | { type: 'NUDGE'; layerId: string; dx: number; dy: number }
  | { type: 'URL_CHANGED'; urlKey: string }
  | { type: 'GET_TAB_URL' }
  | { type: 'TAB_URL'; url: string; urlKey: string };

export interface ExportPayload {
  version: 1;
  urlKey: string;
  exportedAt: string;
  layers: Array<{
    meta: Omit<Layer, 'blobKey' | 'thumbDataUrl'>;
    imageBase64: string;
    mimeType: string;
  }>;
}
