export interface LoadedOverlayImage {
  width: number;
  height: number;
}

/**
 * Draw full-resolution image to canvas via createImageBitmap.
 * Bypasses page CSP img-src restrictions (blob:/data: blocked on Google etc.).
 */
export async function loadBufferToCanvas(
  canvas: HTMLCanvasElement,
  buffer: ArrayBuffer,
  mimeType: string,
  createBitmap: typeof createImageBitmap = createImageBitmap,
): Promise<LoadedOverlayImage> {
  const blob = new Blob([buffer], { type: mimeType });
  const bitmap = await createBitmap(blob);
  const { width, height } = bitmap;

  canvas.width = width;
  canvas.height = height;

  const ctx = canvas.getContext('2d');
  if (!ctx) {
    bitmap.close();
    throw new Error('Canvas 2D context unavailable');
  }

  ctx.clearRect(0, 0, width, height);
  ctx.drawImage(bitmap, 0, 0);
  bitmap.close();

  return { width, height };
}

export function clearOverlayCanvas(canvas: HTMLCanvasElement): void {
  if (canvas.width > 0 && canvas.height > 0) {
    canvas.getContext('2d')?.clearRect(0, 0, canvas.width, canvas.height);
  }
  canvas.width = 0;
  canvas.height = 0;
}

export function applyCssStyles(el: HTMLElement, styles: Record<string, string>): void {
  Object.assign(el.style, styles);
}
