import { isImageFile, resolveImageMimeType } from './thumbnail';

const MIME_TO_EXT: Record<string, string> = {
  'image/png': 'png',
  'image/jpeg': 'jpg',
  'image/gif': 'gif',
  'image/webp': 'webp',
  'image/svg+xml': 'svg',
  'image/bmp': 'bmp',
};

function mimeToExt(mimeType: string): string {
  return MIME_TO_EXT[mimeType] ?? 'png';
}

function isGenericClipboardName(name: string): boolean {
  const lower = name.toLowerCase();
  return !name || lower === 'image.png' || lower === 'blob' || lower === 'image';
}

/** Extract image files from a paste/drop DataTransfer. */
export function extractImageFilesFromClipboard(data: DataTransfer | null): File[] {
  if (!data) return [];

  const files: File[] = [];
  for (const item of data.items) {
    if (item.kind !== 'file' || !item.type.startsWith('image/')) continue;
    const file = item.getAsFile();
    if (file && isImageFile(file)) files.push(file);
  }

  if (files.length === 0) {
    for (const file of data.files) {
      if (isImageFile(file)) files.push(file);
    }
  }

  return files;
}

/** Give clipboard blobs stable names for layer labels and export. */
export function normalizePastedImageFile(file: File, index = 0): File {
  const mimeType = resolveImageMimeType(file);
  if (!isGenericClipboardName(file.name)) {
    return file.type.startsWith('image/') ? file : new File([file], file.name, { type: mimeType });
  }

  const ext = mimeToExt(mimeType);
  const suffix = index > 0 ? `-${index + 1}` : '';
  const name = `paste-${Date.now()}${suffix}.${ext}`;
  return new File([file], name, { type: mimeType });
}

export function preparePastedImageFiles(data: DataTransfer | null): File[] {
  return extractImageFilesFromClipboard(data).map((file, index) =>
    normalizePastedImageFile(file, index),
  );
}

export function shouldHandleSidePanelPaste(data: DataTransfer | null): boolean {
  return preparePastedImageFiles(data).length > 0;
}
