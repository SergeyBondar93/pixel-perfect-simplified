import type { Layer } from './types';

export interface LayerBox {
  x: number;
  y: number;
  width: number;
  height: number;
}

export function getLayerBox(layer: Layer): LayerBox {
  return {
    x: layer.x,
    y: layer.y,
    width: layer.naturalWidth * layer.scale,
    height: layer.naturalHeight * layer.scale,
  };
}

export function centerLayer(
  naturalWidth: number,
  naturalHeight: number,
  scale: number,
  viewportWidth: number,
  viewportHeight: number,
): { x: number; y: number } {
  const w = naturalWidth * scale;
  const h = naturalHeight * scale;
  return {
    x: (viewportWidth - w) / 2,
    y: (viewportHeight - h) / 2,
  };
}

/** Keep at least `minVisible` px of the layer intersecting the viewport. */
export function clampLayerToViewport(
  box: LayerBox,
  viewportWidth: number,
  viewportHeight: number,
  minVisible = 80,
): { x: number; y: number } {
  let { x, y, width, height } = box;

  if (width <= viewportWidth) {
    x = Math.max(0, Math.min(x, viewportWidth - width));
  } else {
    x = Math.max(minVisible - width, Math.min(x, viewportWidth - minVisible));
  }

  if (height <= viewportHeight) {
    y = Math.max(0, Math.min(y, viewportHeight - height));
  } else {
    // Tall images: allow negative y (centered crop), but keep minVisible px visible
    y = Math.max(minVisible - height, Math.min(y, viewportHeight - minVisible));
  }

  return { x, y };
}

export function fitLayerToViewportWidth(
  layer: Layer,
  viewportWidth: number,
  viewportHeight: number,
): Partial<Layer> {
  const scale = viewportWidth / layer.naturalWidth;
  const height = layer.naturalHeight * scale;
  return {
    scale,
    x: 0,
    y: (viewportHeight - height) / 2,
  };
}

export function resetLayerInViewport(
  layer: Layer,
  viewportWidth: number,
  viewportHeight: number,
): Partial<Layer> {
  const scale = 1;
  const pos = centerLayer(layer.naturalWidth, layer.naturalHeight, scale, viewportWidth, viewportHeight);
  return { scale, ...clampLayerToViewport(
    { ...pos, width: layer.naturalWidth, height: layer.naturalHeight },
    viewportWidth,
    viewportHeight,
  ) };
}

export interface OverlayStyleProps {
  display: string;
  width: string;
  height: string;
  left: string;
  top: string;
  opacity: string;
  transform: string;
  transformOrigin: string;
  pointerEvents: string;
  cursor: string;
}

export function buildOverlayImageStyles(
  layer: Layer,
  overlayVisible: boolean,
  clickThrough: boolean,
): OverlayStyleProps {
  const box = getLayerBox(layer);
  const visible = layer.visible && overlayVisible;
  return {
    display: visible ? 'block' : 'none',
    // Native pixel dimensions + GPU scale = sharp rendering
    width: `${layer.naturalWidth}px`,
    height: `${layer.naturalHeight}px`,
    left: `${box.x}px`,
    top: `${box.y}px`,
    opacity: String(layer.opacity),
    transform: `scale(${layer.scale})`,
    transformOrigin: 'top left',
    pointerEvents: clickThrough || layer.locked ? 'none' : 'auto',
    cursor: layer.locked ? 'default' : 'grab',
  };
}

export const OVERLAY_HOST_STYLES: Record<string, string> = {
  position: 'fixed',
  top: '0',
  left: '0',
  width: '100vw',
  height: '100vh',
  zIndex: '2147483647',
  pointerEvents: 'none',
  margin: '0',
  padding: '0',
  border: 'none',
  background: 'transparent',
  overflow: 'visible',
};

export const OVERLAY_SHADOW_CSS = `
  :host {
    all: initial;
    position: fixed !important;
    inset: 0 !important;
    width: 100vw !important;
    height: 100vh !important;
    z-index: 2147483647 !important;
    pointer-events: none !important;
  }
  .pp-overlay {
    position: fixed;
    inset: 0;
    pointer-events: none;
    overflow: visible;
    width: 100vw;
    height: 100vh;
  }
  .pp-layer {
    position: absolute;
    top: 0;
    left: 0;
    margin: 0;
    padding: 0;
    border: none;
    max-width: none;
    max-height: none;
    user-select: none;
    -webkit-user-drag: none;
    touch-action: none;
    image-rendering: auto;
    backface-visibility: hidden;
    background: transparent;
  }
  .pp-layer.dragging { cursor: grabbing !important; }
`;
