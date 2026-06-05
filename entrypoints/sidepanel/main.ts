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
} from '@/lib/thumbnail';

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

async function ensureTab(): Promise<number> {
  if (tabId != null) return tabId;
  const tab = await getActiveTab();
  if (!tab?.id) throw new Error('No active tab');
  tabId = tab.id;
  return tabId;
}

async function syncFromTab(): Promise<void> {
  const id = await ensureTab();
  try {
    const res = await sendToContentTab(id, { type: 'GET_STATE' }) as { state: PageState };
    if (res?.state) {
      state = res.state;
      render();
    }
  } catch {
    const tab = await getActiveTab();
    if (tab?.url) {
      const urlKey = getUrlKey(tab.url);
      state = (await loadPageState(urlKey)) ?? createDefaultPageState(urlKey);
      els.urlDisplay.textContent = urlKey;
      render();
      showStatus('Reload the page to enable overlay on this tab');
    }
  }
}

async function sendToContent(message: Parameters<typeof sendToContentTab>[1]): Promise<void> {
  const id = await ensureTab();
  syncingFromContent = true;
  try {
    const res = await sendToContentTab(id, message) as { state?: PageState };
    if (res?.state) {
      state = res.state;
      render();
    }
  } catch (err) {
    showStatus(`Cannot reach page — reload tab (${String(err)})`);
  } finally {
    syncingFromContent = false;
  }
}

function renderThumbnails(): void {
  els.thumbnails.innerHTML = '';
  if (!state) return;

  for (const layer of state.layers) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'thumb' + (layer.id === state.activeLayerId ? ' active' : '');
    btn.title = layer.name;
    const img = document.createElement('img');
    img.src = layer.thumbDataUrl;
    img.alt = layer.name;
    btn.appendChild(img);
    btn.addEventListener('click', () => {
      void sendToContent({ type: 'SET_ACTIVE_LAYER', layerId: layer.id });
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

async function handleFiles(files: FileList): Promise<void> {
  const id = await ensureTab();
  const viewport = await getTabViewport(id);

  for (const file of Array.from(files)) {
    if (!file.type.startsWith('image/')) continue;

    const blobKey = crypto.randomUUID();
    const thumbDataUrl = await createThumbnail(file);
    const dims = await getImageDimensions(file);

    await saveBlob(blobKey, file, file.type);

    const layer = createLayer(
      file.name,
      blobKey,
      thumbDataUrl,
      dims.width,
      dims.height,
      viewport.width,
      viewport.height,
    );

    await sendToContent({ type: 'ADD_LAYER', layer });
  }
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
  const payload = JSON.parse(text) as ExportPayload;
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
    if (els.fileInput.files?.length) {
      void handleFiles(els.fileInput.files);
      els.fileInput.value = '';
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

  onMessage((message) => {
    if (message.type === 'STATE_CHANGED') {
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
void syncFromTab();
