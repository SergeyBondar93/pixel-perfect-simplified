export function getUrlKey(url: string): string {
  try {
    const parsed = new URL(url);
    return `${parsed.origin}${parsed.pathname}${parsed.search}`;
  } catch {
    return url;
  }
}

export function getCurrentUrlKey(): string {
  return getUrlKey(window.location.href);
}
