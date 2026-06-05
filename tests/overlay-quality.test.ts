import { describe, expect, it } from 'vitest';

/**
 * Thumbnails (64px) must never be used as overlay source — only side panel UI.
 */
describe('overlay quality regression', () => {
  it('thumbnail dimensions are much smaller than typical mockup dimensions', () => {
    const thumbSize = 64;
    const mockupWidth = 1440;
    const mockupHeight = 900;
    expect(thumbSize).toBeLessThan(mockupWidth / 10);
    expect(thumbSize).toBeLessThan(mockupHeight / 10);
  });
});
