import { openDB, type DBSchema, type IDBPDatabase } from 'idb';
import type { Layer, PageState } from './types';
import { ppError, ppLog, ppWarn } from './logger';
import { normalizeArrayBuffer } from './image-data-url';
import { base64ToArrayBuffer } from './thumbnail';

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
    ppLog('storage', 'IndexedDB: opening database', { name: DB_NAME, version: DB_VERSION });
    dbPromise = openDB<PixelPerfectDB>(DB_NAME, DB_VERSION, {
      upgrade(db) {
        ppLog('storage', 'IndexedDB: upgrade', { stores: [...db.objectStoreNames] });
        if (!db.objectStoreNames.contains('blobs')) {
          db.createObjectStore('blobs', { keyPath: 'key' });
          ppLog('storage', 'IndexedDB: created blobs store');
        }
      },
    }).then((db) => {
      ppLog('storage', 'IndexedDB: open success');
      return db;
    }).catch((err) => {
      ppError('storage', 'IndexedDB: open failed', { error: String(err) });
      throw err;
    });
  }
  return dbPromise;
}

export async function saveBlob(key: string, blob: Blob, mimeType: string): Promise<void> {
  ppLog('storage', 'saveBlob start', { key, mimeType, size: blob.size });
  const db = await getDb();
  await db.put('blobs', { key, blob, mimeType });
  ppLog('storage', 'saveBlob done', { key, size: blob.size });
}

export async function getBlob(key: string): Promise<{ blob: Blob; mimeType: string } | undefined> {
  ppLog('storage', 'getBlob start', { key });
  const db = await getDb();
  const record = await db.get('blobs', key);
  if (!record) {
    ppWarn('storage', 'getBlob: NOT FOUND', { key });
    return undefined;
  }
  ppLog('storage', 'getBlob done', { key, mimeType: record.mimeType, size: record.blob.size });
  return { blob: record.blob, mimeType: record.mimeType };
}

const blobBufferCache = new Map<string, { data: ArrayBuffer; mimeType: string }>();

async function blobToArrayBuffer(blob: Blob): Promise<ArrayBuffer> {
  if (typeof blob.arrayBuffer === 'function') {
    return blob.arrayBuffer();
  }
  return new Response(blob).arrayBuffer();
}

/** Cached ArrayBuffer read for extension messaging (avoids repeated IndexedDB + decode). */
export async function getBlobBuffer(
  key: string,
): Promise<{ data: ArrayBuffer; mimeType: string } | undefined> {
  const cached = blobBufferCache.get(key);
  if (cached) {
    ppLog('storage', 'getBlobBuffer cache hit', { key, bytes: cached.data.byteLength });
    return cached;
  }

  const record = await getBlob(key);
  if (!record) return undefined;

  const data = await blobToArrayBuffer(record.blob);
  const entry = { data, mimeType: record.mimeType };
  blobBufferCache.set(key, entry);
  ppLog('storage', 'getBlobBuffer cached', { key, bytes: data.byteLength });
  return entry;
}

export function evictBlobBufferCache(key: string): void {
  blobBufferCache.delete(key);
}

export async function deleteBlob(key: string): Promise<void> {
  ppLog('storage', 'deleteBlob', { key });
  evictBlobBufferCache(key);
  const db = await getDb();
  await db.delete('blobs', key);
  ppLog('storage', 'deleteBlob done', { key });
}

export async function loadPageState(urlKey: string): Promise<PageState | null> {
  const key = STORAGE_PREFIX + urlKey;
  ppLog('storage', 'loadPageState', { urlKey, storageKey: key });
  const result = await chrome.storage.local.get(key);
  const state = (result[key] as PageState) ?? null;
  ppLog('storage', 'loadPageState result', {
    urlKey,
    found: !!state,
    layerCount: state?.layers.length ?? 0,
    activeLayerId: state?.activeLayerId,
  });
  return state;
}

export async function savePageState(state: PageState): Promise<void> {
  const key = STORAGE_PREFIX + state.urlKey;
  ppLog('storage', 'savePageState', {
    urlKey: state.urlKey,
    layerCount: state.layers.length,
    activeLayerId: state.activeLayerId,
    overlayVisible: state.overlayVisible,
  });
  await chrome.storage.local.set({ [key]: state });
  ppLog('storage', 'savePageState done', { urlKey: state.urlKey });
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

export async function fetchBlobFromExtension(
  blobKey: string,
): Promise<{ data: ArrayBuffer; mimeType: string } | null> {
  ppLog('storage', 'fetchBlobFromExtension → REQUEST_BLOB', { blobKey });
  let response: { data?: ArrayBuffer; dataBase64?: string; mimeType?: string; error?: string } | undefined;
  try {
    response = await chrome.runtime.sendMessage({ type: 'REQUEST_BLOB', blobKey }) as typeof response;
  } catch (err) {
    ppError('storage', 'fetchBlobFromExtension: sendMessage threw', { blobKey, error: String(err) });
    return null;
  }

  ppLog('storage', 'fetchBlobFromExtension ← response', {
    blobKey,
    hasResponse: !!response,
    error: response?.error,
    mimeType: response?.mimeType,
    dataType: response?.dataBase64
      ? 'base64'
      : response?.data
        ? (response.data instanceof ArrayBuffer ? 'ArrayBuffer' : typeof response.data)
        : 'none',
    dataBytes: response?.dataBase64
      ? response.dataBase64.length
      : response?.data instanceof ArrayBuffer
        ? response.data.byteLength
        : undefined,
  });

  if (!response || response.error || !response.mimeType) {
    ppWarn('storage', 'fetchBlobFromExtension: FAILED', {
      blobKey,
      reason: response?.error ?? 'empty response',
      response,
    });
    return null;
  }

  const data = response.dataBase64
    ? base64ToArrayBuffer(response.dataBase64)
    : response.data
      ? normalizeArrayBuffer(response.data as ArrayBuffer | Record<string, number>)
      : null;

  if (!data || data.byteLength === 0) {
    ppWarn('storage', 'fetchBlobFromExtension: empty blob data', { blobKey });
    return null;
  }

  ppLog('storage', 'fetchBlobFromExtension: OK', { blobKey, bytes: data.byteLength, mimeType: response.mimeType });
  return { data, mimeType: response.mimeType };
}

export async function deleteBlobViaExtension(blobKey: string): Promise<void> {
  ppLog('storage', 'deleteBlobViaExtension →', { blobKey });
  await chrome.runtime.sendMessage({ type: 'DELETE_BLOB', blobKey });
  ppLog('storage', 'deleteBlobViaExtension done', { blobKey });
}
