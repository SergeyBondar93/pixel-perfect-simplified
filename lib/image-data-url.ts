/** Max size for data: URL fallback (base64 inflates ~33%). */
const DATA_URL_MAX_BYTES = 512 * 1024;

export function createOverlayImageSrc(
  buffer: ArrayBuffer,
  mimeType: string,
): { src: string; revoke: () => void } {
  const blob = new Blob([buffer], { type: mimeType });
  const src = URL.createObjectURL(blob);
  return {
    src,
    revoke: () => URL.revokeObjectURL(src),
  };
}

export function arrayBufferToDataUrl(buffer: ArrayBuffer, mimeType: string): string {
  const bytes = new Uint8Array(buffer);
  let binary = '';
  const chunk = 8192;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return `data:${mimeType};base64,${btoa(binary)}`;
}

export function normalizeArrayBuffer(data: ArrayBuffer | Record<string, number>): ArrayBuffer {
  if (data instanceof ArrayBuffer) return data;
  const values = Object.keys(data)
    .map(Number)
    .sort((a, b) => a - b)
    .map((k) => data[k]!);
  return new Uint8Array(values).buffer;
}

/** Prefer blob URL (lossless). Data URL only for small payloads when blob fails. */
export function resolveOverlayImageSrc(
  buffer: ArrayBuffer,
  mimeType: string,
): { src: string; revoke: () => void; method: 'blob' | 'data' } {
  try {
    const blob = createOverlayImageSrc(buffer, mimeType);
    return { ...blob, method: 'blob' };
  } catch {
    if (buffer.byteLength <= DATA_URL_MAX_BYTES) {
      const src = arrayBufferToDataUrl(buffer, mimeType);
      return { src, revoke: () => {}, method: 'data' };
    }
    throw new Error(`Image too large for overlay (${buffer.byteLength} bytes)`);
  }
}
