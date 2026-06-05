import './overlay.css';
import type { Layer, MessageType, PageState } from '@/lib/types';
import { createDefaultPageState } from '@/lib/types';
import { getCurrentUrlKey } from '@/lib/url-key';
import { debounce, fetchBlobFromExtension, deleteBlobViaExtension, loadPageState, savePageState } from '@/lib/storage';
import { onMessage } from '@/lib/messaging';

const ROOT_ID = 'pixel-perfect-root';

/** Messages handled only by background / side panel — content must ignore these. */
const IGNORED_RUNTIME_MESSAGES = new Set([
  'REQUEST_BLOB',
  'DELETE_BLOB',
  'BLOB_DATA',
  'STATE_CHANGED',
  'LAYER_MOVED',
]);

let state: PageState = createDefaultPageState(getCurrentUrlKey());
let shadowRoot: ShadowRoot | null = null;
let overlayEl: HTMLDivElement | null = null;
let imgEl: HTMLImageElement | null = null;
let blobUrl: string | null = null;

const persist = debounce(async () => {
  await savePageState(state);
}, 300);

async function persistNow(): Promise<void> {
  await savePageState(state);
}

function getActiveLayer(): Layer | undefined {
  if (!state.activeLayerId) return undefined;
  return state.layers.find((l) => l.id === state.activeLayerId);
}

function revokeBlobUrl(): void {
  if (blobUrl) {
    URL.revokeObjectURL(blobUrl);
    blobUrl = null;
  }
}

async function loadBlobForLayer(layer: Layer): Promise<void> {
  revokeBlobUrl();
  const record = await fetchBlobFromExtension(layer.blobKey);
  if (!record) {
    console.warn('[Pixel Perfect] blob not found:', layer.blobKey);
    imgEl?.removeAttribute('src');
    return;
  }
  blobUrl = URL.createObjectURL(new Blob([record.data], { type: record.mimeType }));
  if (imgEl) {
    await new Promise<void>((resolve, reject) => {
      imgEl!.onload = () => resolve();
      imgEl!.onerror = () => reject(new Error('Image failed to load'));
      imgEl!.src = blobUrl!;
    });
  }
}

function applyLayerStyles(layer: Layer): void {
  if (!imgEl || !overlayEl) return;

  const w = layer.naturalWidth * layer.scale;
  const h = layer.naturalHeight * layer.scale;

  imgEl.style.width = `${w}px`;
  imgEl.style.height = `${h}px`;
  imgEl.style.left = `${layer.x}px`;
  imgEl.style.top = `${layer.y}px`;
  imgEl.style.opacity = String(layer.opacity);
  imgEl.style.display = layer.visible && state.overlayVisible ? 'block' : 'none';
  imgEl.style.pointerEvents =
    state.clickThrough || layer.locked ? 'none' : 'auto';
  imgEl.style.cursor = layer.locked ? 'default' : 'grab';
}

function renderOverlay(): void {
  if (!overlayEl) return;

  const layer = getActiveLayer();
  if (!layer || !state.overlayVisible) {
    if (imgEl) imgEl.style.display = 'none';
    overlayEl.style.display = state.overlayVisible ? 'block' : 'none';
    return;
  }

  overlayEl.style.display = 'block';
  applyLayerStyles(layer);
}

async function setState(next: PageState, reloadBlob = true): Promise<void> {
  const prevActive = state.activeLayerId;
  state = next;

  const layer = getActiveLayer();
  if (layer && (reloadBlob || prevActive !== state.activeLayerId)) {
    await loadBlobForLayer(layer);
  } else if (!layer) {
    revokeBlobUrl();
    imgEl?.removeAttribute('src');
  }

  renderOverlay();
  await persist();
  chrome.runtime.sendMessage({ type: 'STATE_CHANGED', state }).catch(() => {});
}

async function initState(): Promise<void> {
  const urlKey = getCurrentUrlKey();
  const saved = await loadPageState(urlKey);
  state = saved ?? createDefaultPageState(urlKey);
  state.urlKey = urlKey;
  const layer = getActiveLayer();
  if (layer) await loadBlobForLayer(layer);
  else revokeBlobUrl();
  renderOverlay();
}

function createOverlay(): void {
  if (document.getElementById(ROOT_ID)) return;

  const host = document.createElement('div');
  host.id = ROOT_ID;
  host.style.cssText = 'all: initial; position: fixed; inset: 0; z-index: 2147483647; pointer-events: none;';
  document.documentElement.appendChild(host);

  shadowRoot = host.attachShadow({ mode: 'open' });

  const style = document.createElement('style');
  style.textContent = `
    .pp-overlay { position: fixed; inset: 0; pointer-events: none; overflow: hidden; }
    .pp-layer { position: absolute; top: 0; left: 0; user-select: none; -webkit-user-drag: none; touch-action: none; }
    .pp-layer.dragging { cursor: grabbing !important; }
  `;
  shadowRoot.appendChild(style);

  overlayEl = document.createElement('div');
  overlayEl.className = 'pp-overlay';
  shadowRoot.appendChild(overlayEl);

  imgEl = document.createElement('img');
  imgEl.className = 'pp-layer';
  imgEl.alt = 'Pixel Perfect overlay';
  imgEl.draggable = false;
  overlayEl.appendChild(imgEl);

  setupDrag();
  setupKeyboard();
}

function setupDrag(): void {
  if (!imgEl) return;

  let dragging = false;
  let startX = 0;
  let startY = 0;
  let layerStartX = 0;
  let layerStartY = 0;
  let activeId: string | null = null;

  const onPointerDown = (e: PointerEvent) => {
    const layer = getActiveLayer();
    if (!layer || layer.locked || state.clickThrough || !state.overlayVisible) return;

    dragging = true;
    activeId = layer.id;
    startX = e.clientX;
    startY = e.clientY;
    layerStartX = layer.x;
    layerStartY = layer.y;
    imgEl!.classList.add('dragging');
    imgEl!.setPointerCapture(e.pointerId);
    e.preventDefault();
  };

  const onPointerMove = (e: PointerEvent) => {
    if (!dragging || !activeId) return;
    const layer = state.layers.find((l) => l.id === activeId);
    if (!layer) return;

    layer.x = layerStartX + (e.clientX - startX);
    layer.y = layerStartY + (e.clientY - startY);
    applyLayerStyles(layer);
  };

  const onPointerUp = (e: PointerEvent) => {
    if (!dragging || !activeId) return;
    dragging = false;
    imgEl!.classList.remove('dragging');
    imgEl!.releasePointerCapture(e.pointerId);

    const layer = state.layers.find((l) => l.id === activeId);
    if (layer) {
      void persist();
      chrome.runtime.sendMessage({
        type: 'LAYER_MOVED',
        layerId: layer.id,
        x: layer.x,
        y: layer.y,
      }).catch(() => {});
    }
    activeId = null;
  };

  imgEl.addEventListener('pointerdown', onPointerDown);
  imgEl.addEventListener('pointermove', onPointerMove);
  imgEl.addEventListener('pointerup', onPointerUp);
  imgEl.addEventListener('pointercancel', onPointerUp);
}

function setupKeyboard(): void {
  window.addEventListener('keydown', (e) => {
    if (!document.getElementById(ROOT_ID)) return;
    const target = e.target as HTMLElement;
    if (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable) return;

    if (e.key === 'h' || e.key === 'H') {
      state.overlayVisible = !state.overlayVisible;
      renderOverlay();
      void persist();
      chrome.runtime.sendMessage({ type: 'STATE_CHANGED', state }).catch(() => {});
      e.preventDefault();
      return;
    }

    const layer = getActiveLayer();
    if (!layer || layer.locked) return;

    const step = e.shiftKey ? 10 : 1;
    let dx = 0;
    let dy = 0;

    switch (e.key) {
      case 'ArrowLeft': dx = -step; break;
      case 'ArrowRight': dx = step; break;
      case 'ArrowUp': dy = -step; break;
      case 'ArrowDown': dy = step; break;
      default: return;
    }

    layer.x += dx;
    layer.y += dy;
    applyLayerStyles(layer);
    void persist();
    chrome.runtime.sendMessage({
      type: 'LAYER_MOVED',
      layerId: layer.id,
      x: layer.x,
      y: layer.y,
    }).catch(() => {});
    e.preventDefault();
  });
}

function fitLayerToWidth(layerId: string): void {
  const layer = state.layers.find((l) => l.id === layerId);
  if (!layer) return;
  layer.scale = window.innerWidth / layer.naturalWidth;
  layer.x = 0;
  layer.y = (window.innerHeight - layer.naturalHeight * layer.scale) / 2;
}

function resetLayerPosition(layerId: string): void {
  const layer = state.layers.find((l) => l.id === layerId);
  if (!layer) return;
  layer.scale = 1;
  layer.x = (window.innerWidth - layer.naturalWidth) / 2;
  layer.y = (window.innerHeight - layer.naturalHeight) / 2;
}

function patchLayer(layerId: string, patch: Partial<Layer>): void {
  const idx = state.layers.findIndex((l) => l.id === layerId);
  if (idx === -1) return;
  state.layers[idx] = { ...state.layers[idx]!, ...patch };
}

function setupSpaNavigation(): void {
  const notifyUrlChange = () => {
    void initState().then(() => {
      chrome.runtime.sendMessage({ type: 'STATE_CHANGED', state }).catch(() => {});
    });
  };

  window.addEventListener('popstate', notifyUrlChange);

  const origPush = history.pushState.bind(history);
  const origReplace = history.replaceState.bind(history);

  history.pushState = (...args) => {
    origPush(...args);
    notifyUrlChange();
  };
  history.replaceState = (...args) => {
    origReplace(...args);
    notifyUrlChange();
  };
}

export default defineContentScript({
  matches: ['<all_urls>'],
  runAt: 'document_idle',
  main() {
    createOverlay();
    void initState();
    setupSpaNavigation();

    onMessage((message: MessageType) => {
      if (IGNORED_RUNTIME_MESSAGES.has(message.type)) {
        return undefined;
      }

      switch (message.type) {
        case 'GET_STATE':
          return { state };

        case 'SET_STATE':
          return setState(message.state).then(() => ({ state }));

        case 'UPDATE_LAYER':
          patchLayer(message.layerId, message.patch);
          if (message.layerId === state.activeLayerId) renderOverlay();
          return persistNow().then(() => {
            chrome.runtime.sendMessage({ type: 'STATE_CHANGED', state }).catch(() => {});
            return { state };
          });

        case 'SET_ACTIVE_LAYER':
          state.activeLayerId = message.layerId;
          return (async () => {
            const layer = getActiveLayer();
            if (layer) await loadBlobForLayer(layer);
            else revokeBlobUrl();
            renderOverlay();
            await persistNow();
            return { state };
          })();

        case 'ADD_LAYER':
          return (async () => {
            state.layers.push(message.layer);
            state.activeLayerId = message.layer.id;
            state.urlKey = getCurrentUrlKey();
            await loadBlobForLayer(message.layer);
            renderOverlay();
            await persistNow();
            chrome.runtime.sendMessage({ type: 'STATE_CHANGED', state }).catch(() => {});
            return { state };
          })();

        case 'REMOVE_LAYER':
          return (async () => {
            const layer = state.layers.find((l) => l.id === message.layerId);
            if (layer) await deleteBlobViaExtension(layer.blobKey);
            state.layers = state.layers.filter((l) => l.id !== message.layerId);
            if (state.activeLayerId === message.layerId) {
              state.activeLayerId = state.layers[0]?.id ?? null;
              const active = getActiveLayer();
              if (active) await loadBlobForLayer(active);
              else revokeBlobUrl();
            }
            renderOverlay();
            await persistNow();
            return { state };
          })();

        case 'TOGGLE_OVERLAY':
          state.overlayVisible = message.visible;
          renderOverlay();
          return persistNow().then(() => ({ state }));

        case 'TOGGLE_CLICK_THROUGH':
          state.clickThrough = message.enabled;
          renderOverlay();
          return persistNow().then(() => ({ state }));

        case 'FIT_WIDTH':
          fitLayerToWidth(message.layerId);
          renderOverlay();
          return persistNow().then(() => ({ state }));

        case 'RESET_POSITION':
          resetLayerPosition(message.layerId);
          renderOverlay();
          return persistNow().then(() => ({ state }));

        case 'NUDGE': {
          const l = state.layers.find((x) => x.id === message.layerId);
          if (l) {
            patchLayer(message.layerId, { x: l.x + message.dx, y: l.y + message.dy });
          }
          renderOverlay();
          return persistNow().then(() => ({ state }));
        }

        case 'GET_VIEWPORT':
          return { width: window.innerWidth, height: window.innerHeight };

        case 'URL_CHANGED':
          if (message.urlKey !== state.urlKey) {
            return initState().then(() => ({ state }));
          }
          return { state };

        default:
          return undefined;
      }
    });
  },
});
