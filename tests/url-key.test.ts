import { describe, expect, it } from 'vitest';
import { getUrlKey, getCurrentUrlKey } from '@/lib/url-key';

describe('url-key', () => {
  it('getUrlKey strips hash and keeps query', () => {
    const key = getUrlKey('https://example.com/path?q=1#hash');
    expect(key).toBe('https://example.com/path?q=1');
  });

  it('getUrlKey keeps origin pathname and search', () => {
    expect(getUrlKey('https://google.com/search?q=test')).toBe('https://google.com/search?q=test');
  });

  it('getUrlKey returns input on invalid URL', () => {
    expect(getUrlKey('not-a-url')).toBe('not-a-url');
  });

  it('getCurrentUrlKey uses window.location.href', () => {
    window.history.pushState({}, '', '/foo?bar=1#baz');
    expect(getCurrentUrlKey()).toContain('/foo?bar=1');
    expect(getCurrentUrlKey()).not.toContain('#');
  });
});
