import type { LoadedOverlayImage } from './overlay-canvas';

interface CachedLayerImage {
  bitmap: ImageBitmap;
  width: number;
  height: number;
}

const cache = new Map<string, CachedLayerImage>();

export function hasCachedLayerImage(blobKey: string): boolean {
  return cache.has(blobKey);
}

export function drawCachedLayerImage(
  canvas: HTMLCanvasElement,
  blobKey: string,
): LoadedOverlayImage | null {
  const entry = cache.get(blobKey);
  if (!entry) return null;

  canvas.width = entry.width;
  canvas.height = entry.height;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  ctx.clearRect(0, 0, entry.width, entry.height);
  ctx.drawImage(entry.bitmap, 0, 0);
  return { width: entry.width, height: entry.height };
}

export async function decodeAndCacheLayerImage(
  blobKey: string,
  buffer: ArrayBuffer,
  mimeType: string,
  createBitmap: typeof createImageBitmap = createImageBitmap,
): Promise<LoadedOverlayImage> {
  const blob = new Blob([buffer], { type: mimeType });
  const bitmap = await createBitmap(blob);
  const { width, height } = bitmap;

  evictLayerImageCache(blobKey);
  cache.set(blobKey, { bitmap, width, height });
  return { width, height };
}

export function evictLayerImageCache(blobKey: string): void {
  const entry = cache.get(blobKey);
  if (!entry) return;
  entry.bitmap.close();
  cache.delete(blobKey);
}

export function prefetchLayerImage(
  blobKey: string,
  fetch: () => Promise<{ data: ArrayBuffer; mimeType: string } | null>,
): void {
  if (cache.has(blobKey)) return;

  void fetch().then(async (record) => {
    if (!record || cache.has(blobKey)) return;
    await decodeAndCacheLayerImage(blobKey, record.data, record.mimeType);
  });
}
