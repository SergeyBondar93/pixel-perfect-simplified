import { describe, expect, it } from 'vitest';
import {
  extractImageFilesFromClipboard,
  normalizePastedImageFile,
  preparePastedImageFiles,
  shouldHandleSidePanelPaste,
} from '@/lib/clipboard-image';

function makeDataTransfer(files: File[]): DataTransfer {
  const dt = new DataTransfer();
  for (const file of files) dt.items.add(file);
  return dt;
}

describe('clipboard-image', () => {
  it('extractImageFilesFromClipboard returns image files only', () => {
    const dt = makeDataTransfer([
      new File(['png'], 'shot.png', { type: 'image/png' }),
      new File(['txt'], 'notes.txt', { type: 'text/plain' }),
    ]);
    const files = extractImageFilesFromClipboard(dt);
    expect(files).toHaveLength(1);
    expect(files[0]!.type).toBe('image/png');
  });

  it('preparePastedImageFiles renames generic clipboard filenames', () => {
    const dt = makeDataTransfer([new File(['png'], 'image.png', { type: 'image/png' })]);
    const files = preparePastedImageFiles(dt);
    expect(files).toHaveLength(1);
    expect(files[0]!.name).toMatch(/^paste-\d+\.png$/);
    expect(files[0]!.type).toBe('image/png');
  });

  it('normalizePastedImageFile keeps meaningful filenames', () => {
    const file = new File(['png'], 'mockup-red.png', { type: 'image/png' });
    expect(normalizePastedImageFile(file).name).toBe('mockup-red.png');
  });

  it('shouldHandleSidePanelPaste requires image data', () => {
    const dt = makeDataTransfer([new File(['png'], 'a.png', { type: 'image/png' })]);
    expect(shouldHandleSidePanelPaste(dt)).toBe(true);
    expect(shouldHandleSidePanelPaste(makeDataTransfer([]))).toBe(false);
    expect(shouldHandleSidePanelPaste(null)).toBe(false);
  });
});
