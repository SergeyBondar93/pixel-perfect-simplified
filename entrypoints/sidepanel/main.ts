import './style.css';
import type { ExportPayload, Layer, PageState } from '@/lib/types';
import { createDefaultPageState, createLayer } from '@/lib/types';
import { getUrlKey } from '@/lib/url-key';
import {
  getActiveTab,
  getTabViewport,
  onMessage,
  sendToContentTab,
} from '@/lib/messaging';
import {
  getBlob,
  loadPageState,
  saveBlob,
  savePageState,
} from '@/lib/storage';
import {
  arrayBufferToBase64,
  base64ToArrayBuffer,
  createThumbnail,
  getImageDimensions,
  isImageFile,
  resolveImageMimeType,
} from '@/lib/thumbnail';
import { ppError, ppLog, ppWarn } from '@/lib/logger';
import { patchLayerInState } from '@/lib/content-state';
import { preparePastedImageFiles, shouldHandleSidePanelPaste } from '@/lib/clipboard-image';
import { resolveThumbnailClick } from '@/lib/thumbnail-click';

let state: PageState | null = null;
let tabId: number | null = null;
let syncingFromContent = false;

const $ = <T extends HTMLElement>(sel: string) => document.querySelector<T>(sel)!;

const els = {
  thumbnails: $('div#thumbnails'),
  fileInput: $('input#file-input') as HTMLInputElement,
  controls: $('section#controls'),
  opacity: $('input#opacity') as HTMLInputElement,
  opacityVal: $('span#opacity-val'),
  scale: $('input#scale') as HTMLInputElement,
  scaleVal: $('span#scale-val'),
  x: $('input#x') as HTMLInputElement,
  y: $('input#y') as HTMLInputElement,
  lockBtn: $('button#lock-btn'),
  fitBtn: $('button#fit-btn'),
  resetBtn: $('button#reset-btn'),
  deleteBtn: $('button#delete-btn'),
  toggleOverlay: $('button#toggle-overlay'),
  clickThrough: $('input#click-through') as HTMLInputElement,
  exportBtn: $('button#export-btn'),
  importInput: $('input#import-input') as HTMLInputElement,
  status: $('p#status'),
  urlDisplay: $('p#url-display'),
};

function showStatus(msg: string, ms = 2000): void {
  els.status.textContent = msg;
  if (ms > 0) setTimeout(() => { els.status.textContent = ''; }, ms);
}

function getActiveLayer(): Layer | undefined {
  if (!state?.activeLayerId) return undefined;
  return state.layers.find((l) => l.id === state!.activeLayerId);
}

async function resolvePageTab(): Promise<chrome.tabs.Tab | undefined> {
  const tabs = await chrome.tabs.query({});

  if (state?.urlKey) {
    const byUrlKey = tabs.find((t) => t.url === state!.urlKey);
    if (byUrlKey?.id) return byUrlKey;
  }

  return tabs.find(
    (t) =>
      t.id != null &&
      t.url &&
      !t.url.startsWith('chrome-extension://') &&
      !t.url.startsWith('chrome://'),
  );
}

async function ensureTab(): Promise<number> {
  if (tabId != null) {
    try {
      const cached = await chrome.tabs.get(tabId);
      if (
        cached.url &&
        !cached.url.startsWith('chrome-extension://') &&
        !cached.url.startsWith('chrome://')
      ) {
        ppLog('sidepanel', 'ensureTab: cached', { tabId });
        return tabId;
      }
    } catch {
      // tab closed
    }
    tabId = null;
  }

  const tab = await resolvePageTab();
  ppLog('sidepanel', 'ensureTab: resolved', { tabId: tab?.id, url: tab?.url });

  if (!tab?.id) throw new Error('No active tab');
  tabId = tab.id;
  return tabId;
}

async function syncFromTab(): Promise<void> {
  ppLog('sidepanel', 'syncFromTab START');
  const id = await ensureTab();
  try {
    const res = await sendToContentTab(id, { type: 'GET_STATE' }) as { state: PageState };
    ppLog('sidepanel', 'syncFromTab: got state from content', {
      layerCount: res?.state?.layers.length,
      activeLayerId: res?.state?.activeLayerId,
    });
    if (res?.state) {
      state = res.state;
      render();
    }
  } catch (err) {
    ppWarn('sidepanel', 'syncFromTab: content unreachable', { error: String(err) });
    const tab = await getActiveTab();
    if (tab?.url) {
      const urlKey = getUrlKey(tab.url);
      state = (await loadPageState(urlKey)) ?? createDefaultPageState(urlKey);
      els.urlDisplay.textContent = urlKey;
      render();
      showStatus('Reload the page to enable overlay on this tab');
    }
  }
  ppLog('sidepanel', 'syncFromTab DONE');
}

async function sendToContent(message: Parameters<typeof sendToContentTab>[1]): Promise<void> {
  const id = await ensureTab();
  ppLog('sidepanel', 'sendToContent →', { tabId: id, type: message.type });
  syncingFromContent = true;
  try {
    const res = await sendToContentTab(id, message) as { state?: PageState };
    ppLog('sidepanel', 'sendToContent ← OK', {
      type: message.type,
      layerCount: res?.state?.layers.length,
      activeLayerId: res?.state?.activeLayerId,
    });
    if (res?.state) {
      state = res.state;
      render();
    }
  } catch (err) {
    ppError('sidepanel', 'sendToContent ← FAIL', { type: message.type, error: String(err) });
    showStatus(`Cannot reach page — reload tab (${String(err)})`);
  } finally {
    syncingFromContent = false;
  }
}

async function handleThumbnailClick(layerId: string): Promise<void> {
  if (!state) return;
  const action = resolveThumbnailClick(state.layers, state.activeLayerId, layerId);
  if (!action) return;

  switch (action.kind) {
    case 'show-and-activate':
      state = patchLayerInState(state, action.layerId, { visible: true });
      state = { ...state, activeLayerId: action.layerId };
      render();
      await sendToContent({
        type: 'SET_ACTIVE_LAYER',
        layerId: action.layerId,
        patch: { visible: true },
      });
      break;
    case 'hide':
      state = patchLayerInState(state, action.layerId, { visible: false });
      render();
      await sendToContent({ type: 'UPDATE_LAYER', layerId: action.layerId, patch: { visible: false } });
      break;
    case 'activate':
      state = { ...state, activeLayerId: action.layerId };
      render();
      await sendToContent({ type: 'SET_ACTIVE_LAYER', layerId: action.layerId });
      break;
  }
}

function renderThumbnails(): void {
  els.thumbnails.innerHTML = '';
  if (!state) return;

  for (const layer of state.layers) {
    const btn = document.createElement('button');
    btn.type = 'button';
    const classes = ['thumb'];
    if (layer.id === state.activeLayerId) classes.push('active');
    if (!layer.visible) classes.push('hidden');
    btn.className = classes.join(' ');
    btn.title = layer.visible ? layer.name : `${layer.name} (hidden)`;
    const img = document.createElement('img');
    img.src = layer.thumbDataUrl;
    img.alt = layer.name;
    btn.appendChild(img);
    btn.addEventListener('click', () => {
      void handleThumbnailClick(layer.id);
    });
    els.thumbnails.appendChild(btn);
  }
}

function renderControls(): void {
  const layer = getActiveLayer();
  if (!layer || !state) {
    els.controls.classList.add('hidden');
    return;
  }

  els.controls.classList.remove('hidden');
  els.opacity.value = String(layer.opacity);
  els.opacityVal.textContent = layer.opacity.toFixed(2);
  els.scale.value = String(layer.scale);
  els.scaleVal.textContent = layer.scale.toFixed(2);
  els.x.value = String(Math.round(layer.x));
  els.y.value = String(Math.round(layer.y));
  els.lockBtn.classList.toggle('active', layer.locked);
  els.lockBtn.textContent = layer.locked ? '🔓 Unlock' : '🔒 Lock';
  els.toggleOverlay.classList.toggle('off', !state.overlayVisible);
  els.clickThrough.checked = state.clickThrough;
}

function render(): void {
  if (state) els.urlDisplay.textContent = state.urlKey;
  renderThumbnails();
  renderControls();
}

async function handleFiles(fileList: File[]): Promise<void> {
  // Copy to array BEFORE any await — clearing <input> invalidates live FileList
  const files = [...fileList];
  ppLog('sidepanel', 'handleFiles START', { count: files.length, names: files.map((f) => f.name) });

  if (files.length === 0) {
    ppWarn('sidepanel', 'handleFiles: empty file list after copy');
    showStatus('No files selected');
    return;
  }

  const id = await ensureTab();
  const viewport = await getTabViewport(id);
  ppLog('sidepanel', 'handleFiles viewport', viewport);

  for (const file of files) {
    ppLog('sidepanel', 'handleFiles: processing file', { name: file.name, type: file.type, size: file.size });
    if (!isImageFile(file)) {
      ppWarn('sidepanel', 'handleFiles: skipped non-image', { name: file.name, type: file.type });
      continue;
    }

    const mimeType = resolveImageMimeType(file);
    const blobKey = crypto.randomUUID();
    ppLog('sidepanel', 'handleFiles: creating thumbnail', { blobKey, mimeType });
    const thumbDataUrl = await createThumbnail(file);
    const dims = await getImageDimensions(file);
    ppLog('sidepanel', 'handleFiles: dimensions', dims);

    ppLog('sidepanel', 'handleFiles: saveBlob → IndexedDB', { blobKey, size: file.size });
    await saveBlob(blobKey, file, mimeType);

    // Verify blob saved
    const verify = await getBlob(blobKey);
    ppLog('sidepanel', 'handleFiles: saveBlob verify', {
      blobKey,
      found: !!verify,
      verifySize: verify?.blob.size,
    });

    const layer = createLayer(
      file.name,
      blobKey,
      thumbDataUrl,
      dims.width,
      dims.height,
      viewport.width,
      viewport.height,
    );
    ppLog('sidepanel', 'handleFiles: layer created', {
      id: layer.id,
      blobKey: layer.blobKey,
      x: layer.x,
      y: layer.y,
      scale: layer.scale,
      opacity: layer.opacity,
    });

    ppLog('sidepanel', 'handleFiles: sendToContent ADD_LAYER');
    await sendToContent({ type: 'ADD_LAYER', layer });
    ppLog('sidepanel', 'handleFiles: ADD_LAYER done for', { name: file.name });
  }
  ppLog('sidepanel', 'handleFiles DONE');
}

async function handleExport(): Promise<void> {
  if (!state || state.layers.length === 0) {
    showStatus('Nothing to export');
    return;
  }

  const payload: ExportPayload = {
    version: 1,
    urlKey: state.urlKey,
    exportedAt: new Date().toISOString(),
    layers: [],
  };

  for (const layer of state.layers) {
    const record = await getBlob(layer.blobKey);
    if (!record) continue;
    const buffer = await record.blob.arrayBuffer();
    const { blobKey: _bk, thumbDataUrl: _td, ...meta } = layer;
    payload.layers.push({
      meta,
      imageBase64: arrayBufferToBase64(buffer),
      mimeType: record.mimeType,
    });
  }

  const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `pixel-perfect-${Date.now()}.json`;
  a.click();
  URL.revokeObjectURL(url);
  showStatus('Exported');
}

async function handleImport(file: File): Promise<void> {
  const text = await file.text();
  let payload: ExportPayload;
  try {
    payload = JSON.parse(text) as ExportPayload;
  } catch {
    showStatus('Invalid import file');
    return;
  }
  if (payload.version !== 1 || !Array.isArray(payload.layers)) {
    showStatus('Invalid import file');
    return;
  }

  const id = await ensureTab();
  const viewport = await getTabViewport(id);

  for (const item of payload.layers) {
    const blobKey = crypto.randomUUID();
    const buffer = base64ToArrayBuffer(item.imageBase64);
    const blob = new Blob([buffer], { type: item.mimeType });
    const thumbDataUrl = await createThumbnail(blob);

    await saveBlob(blobKey, blob, item.mimeType);

    const layer: Layer = {
      ...item.meta,
      id: crypto.randomUUID(),
      blobKey,
      thumbDataUrl,
    };

    if (layer.x === 0 && layer.y === 0) {
      layer.x = (viewport.width - layer.naturalWidth * layer.scale) / 2;
      layer.y = (viewport.height - layer.naturalHeight * layer.scale) / 2;
    }

    await sendToContent({ type: 'ADD_LAYER', layer });
  }

  showStatus(`Imported ${payload.layers.length} layer(s)`);
}

function bindEvents(): void {
  els.fileInput.addEventListener('change', () => {
    const picked = els.fileInput.files;
    if (picked?.length) {
      const files = Array.from(picked);
      els.fileInput.value = '';
      void handleFiles(files);
    }
  });

  els.opacity.addEventListener('input', () => {
    const layer = getActiveLayer();
    if (!layer || syncingFromContent) return;
    const opacity = parseFloat(els.opacity.value);
    els.opacityVal.textContent = opacity.toFixed(2);
    void sendToContent({ type: 'UPDATE_LAYER', layerId: layer.id, patch: { opacity } });
  });

  els.scale.addEventListener('input', () => {
    const layer = getActiveLayer();
    if (!layer || syncingFromContent) return;
    const scale = parseFloat(els.scale.value);
    els.scaleVal.textContent = scale.toFixed(2);
    void sendToContent({ type: 'UPDATE_LAYER', layerId: layer.id, patch: { scale } });
  });

  const updateCoords = () => {
    const layer = getActiveLayer();
    if (!layer || syncingFromContent) return;
    void sendToContent({
      type: 'UPDATE_LAYER',
      layerId: layer.id,
      patch: { x: parseFloat(els.x.value) || 0, y: parseFloat(els.y.value) || 0 },
    });
  };
  els.x.addEventListener('change', updateCoords);
  els.y.addEventListener('change', updateCoords);

  els.lockBtn.addEventListener('click', () => {
    const layer = getActiveLayer();
    if (!layer) return;
    void sendToContent({ type: 'UPDATE_LAYER', layerId: layer.id, patch: { locked: !layer.locked } });
  });

  els.fitBtn.addEventListener('click', () => {
    const layer = getActiveLayer();
    if (!layer) return;
    void sendToContent({ type: 'FIT_WIDTH', layerId: layer.id });
  });

  els.resetBtn.addEventListener('click', () => {
    const layer = getActiveLayer();
    if (!layer) return;
    void sendToContent({ type: 'RESET_POSITION', layerId: layer.id });
  });

  els.deleteBtn.addEventListener('click', () => {
    const layer = getActiveLayer();
    if (!layer) return;
    if (!confirm(`Delete layer "${layer.name}"?`)) return;
    void sendToContent({ type: 'REMOVE_LAYER', layerId: layer.id });
  });

  els.toggleOverlay.addEventListener('click', () => {
    if (!state) return;
    void sendToContent({ type: 'TOGGLE_OVERLAY', visible: !state.overlayVisible });
  });

  els.clickThrough.addEventListener('change', () => {
    void sendToContent({ type: 'TOGGLE_CLICK_THROUGH', enabled: els.clickThrough.checked });
  });

  els.exportBtn.addEventListener('click', () => void handleExport());
  els.importInput.addEventListener('change', () => {
    const file = els.importInput.files?.[0];
    if (file) void handleImport(file);
    els.importInput.value = '';
  });

  document.addEventListener('paste', (event) => {
    if (!shouldHandleSidePanelPaste(event.clipboardData)) return;
    const files = preparePastedImageFiles(event.clipboardData);
    event.preventDefault();
    ppLog('sidepanel', 'paste: image from clipboard', { count: files.length, names: files.map((f) => f.name) });
    void handleFiles(files);
  });

  onMessage('sidepanel', (message) => {
    ppLog('sidepanel', 'runtime message received', { type: message.type });
    if (message.type === 'STATE_CHANGED') {
      ppLog('sidepanel', 'STATE_CHANGED', { layerCount: message.state.layers.length });
      state = message.state;
      render();
    }
    if (message.type === 'LAYER_MOVED') {
      if (!state) return;
      const layer = state.layers.find((l) => l.id === message.layerId);
      if (layer) {
        layer.x = message.x;
        layer.y = message.y;
        if (layer.id === state.activeLayerId) {
          els.x.value = String(Math.round(message.x));
          els.y.value = String(Math.round(message.y));
        }
      }
    }
  });

  chrome.tabs.onActivated.addListener(() => {
    tabId = null;
    void syncFromTab();
  });

  chrome.tabs.onUpdated.addListener((_id, info) => {
    if (info.url || info.status === 'complete') {
      tabId = null;
      void syncFromTab();
    }
  });
}

bindEvents();
ppLog('sidepanel', '========== SIDE PANEL LOADED ==========');
void syncFromTab();
