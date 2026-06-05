import { openDB, type DBSchema, type IDBPDatabase } from 'idb';
import type { Layer, PageState } from './types';

interface PixelPerfectDB extends DBSchema {
  blobs: {
    key: string;
    value: { key: string; blob: Blob; mimeType: string };
  };
}

const DB_NAME = 'pixel-perfect';
const DB_VERSION = 1;
const STORAGE_PREFIX = 'pageState:';

let dbPromise: Promise<IDBPDatabase<PixelPerfectDB>> | null = null;

function getDb(): Promise<IDBPDatabase<PixelPerfectDB>> {
  if (!dbPromise) {
    dbPromise = openDB<PixelPerfectDB>(DB_NAME, DB_VERSION, {
      upgrade(db) {
        if (!db.objectStoreNames.contains('blobs')) {
          db.createObjectStore('blobs', { keyPath: 'key' });
        }
      },
    });
  }
  return dbPromise;
}

export async function saveBlob(key: string, blob: Blob, mimeType: string): Promise<void> {
  const db = await getDb();
  await db.put('blobs', { key, blob, mimeType });
}

export async function getBlob(key: string): Promise<{ blob: Blob; mimeType: string } | undefined> {
  const db = await getDb();
  const record = await db.get('blobs', key);
  if (!record) return undefined;
  return { blob: record.blob, mimeType: record.mimeType };
}

export async function deleteBlob(key: string): Promise<void> {
  const db = await getDb();
  await db.delete('blobs', key);
}

export async function loadPageState(urlKey: string): Promise<PageState | null> {
  const key = STORAGE_PREFIX + urlKey;
  const result = await chrome.storage.local.get(key);
  return (result[key] as PageState) ?? null;
}

export async function savePageState(state: PageState): Promise<void> {
  const key = STORAGE_PREFIX + state.urlKey;
  await chrome.storage.local.set({ [key]: state });
}

export async function removeLayerBlob(layer: Layer): Promise<void> {
  await deleteBlob(layer.blobKey);
}

export function debounce<T extends (...args: Parameters<T>) => void>(
  fn: T,
  ms: number,
): (...args: Parameters<T>) => void {
  let timer: ReturnType<typeof setTimeout> | null = null;
  return (...args: Parameters<T>) => {
    if (timer) clearTimeout(timer);
    timer = setTimeout(() => fn(...args), ms);
  };
}

/** Request blob from background service worker (extension IndexedDB). */
export async function fetchBlobFromExtension(
  blobKey: string,
): Promise<{ data: ArrayBuffer; mimeType: string } | null> {
  const response = await chrome.runtime.sendMessage({ type: 'REQUEST_BLOB', blobKey }) as
    | { data?: ArrayBuffer; mimeType?: string; error?: string }
    | undefined;

  if (!response || response.error || !response.data || !response.mimeType) {
    console.warn('[Pixel Perfect] fetchBlob failed:', response?.error ?? 'empty response');
    return null;
  }

  const data =
    response.data instanceof ArrayBuffer
      ? response.data
      : new Uint8Array(Object.values(response.data as unknown as Record<string, number>)).buffer;

  return { data, mimeType: response.mimeType };
}

/** Delete blob via background service worker. */
export async function deleteBlobViaExtension(blobKey: string): Promise<void> {
  await chrome.runtime.sendMessage({ type: 'DELETE_BLOB', blobKey });
}
