import { describe, expect, it } from 'vitest';

/**
 * Regression: handleFiles must copy FileList before any await.
 * Chrome clears the live FileList when input.value = '' (can happen before async work runs).
 */
describe('sidepanel file upload regression', () => {
  it('copied File[] survives after input reset (defensive pattern)', () => {
    const input = document.createElement('input');
    input.type = 'file';

    const dt = new DataTransfer();
    dt.items.add(new File(['pixels'], 'mock.png', { type: 'image/png' }));
    input.files = dt.files;

    const copied = Array.from(input.files);
    input.value = '';

    expect(copied.length).toBe(1);
    expect(copied[0]!.name).toBe('mock.png');
    expect(copied[0]!.type).toBe('image/png');
  });

  it('handleFiles pattern: snapshot before async viewport fetch', async () => {
    const dt = new DataTransfer();
    dt.items.add(new File(['x'], 'a.png', { type: 'image/png' }));
    const snapshot = Array.from(dt.files);

    await Promise.resolve(); // simulate ensureTab / getTabViewport

    expect(snapshot.length).toBe(1);
    expect(snapshot[0]!.name).toBe('a.png');
  });
});
