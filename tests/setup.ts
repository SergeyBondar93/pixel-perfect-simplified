import 'fake-indexeddb/auto';
import { vi } from 'vitest';

const storageData: Record<string, unknown> = {};

vi.stubGlobal('chrome', {
  storage: {
    local: {
      get: vi.fn(async (keys: string | string[] | Record<string, unknown>) => {
        if (typeof keys === 'string') return { [keys]: storageData[keys] };
        if (Array.isArray(keys)) {
          const out: Record<string, unknown> = {};
          for (const k of keys) out[k] = storageData[k];
          return out;
        }
        return { ...storageData };
      }),
      set: vi.fn(async (items: Record<string, unknown>) => {
        Object.assign(storageData, items);
      }),
    },
  },
  runtime: {
    sendMessage: vi.fn(async () => ({})),
    onMessage: { addListener: vi.fn() },
    lastError: null,
  },
  tabs: {
    sendMessage: vi.fn(async () => ({})),
    query: vi.fn(async () => [{ id: 1, url: 'https://example.com/' }]),
  },
  scripting: {
    executeScript: vi.fn(async () => []),
    insertCSS: vi.fn(async () => {}),
  },
});

export function resetChromeStorage(): void {
  for (const k of Object.keys(storageData)) delete storageData[k];
}

export function getChromeStorageData(): Record<string, unknown> {
  return storageData;
}
