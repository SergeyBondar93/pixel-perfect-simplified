import type { Layer } from './types';

export type ThumbnailClickAction =
  | { kind: 'hide'; layerId: string }
  | { kind: 'show-and-activate'; layerId: string }
  | { kind: 'activate'; layerId: string };

/** Click hidden thumb → show + activate; click active visible thumb → hide; else switch active layer. */
export function resolveThumbnailClick(
  layers: Layer[],
  activeLayerId: string | null,
  clickedLayerId: string,
): ThumbnailClickAction | null {
  const layer = layers.find((l) => l.id === clickedLayerId);
  if (!layer) return null;

  if (!layer.visible) {
    return { kind: 'show-and-activate', layerId: clickedLayerId };
  }
  if (activeLayerId === clickedLayerId) {
    return { kind: 'hide', layerId: clickedLayerId };
  }
  return { kind: 'activate', layerId: clickedLayerId };
}
