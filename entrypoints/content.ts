import './overlay.css';
import type { Layer, MessageType, PageState } from '@/lib/types';
import { createDefaultPageState } from '@/lib/types';
import { getCurrentUrlKey } from '@/lib/url-key';
import { debounce, fetchBlobFromExtension, deleteBlobViaExtension, loadPageState, savePageState } from '@/lib/storage';
import { onMessage } from '@/lib/messaging';
import { ppError, ppLog, ppWarn } from '@/lib/logger';

const ROOT_ID = 'pixel-perfect-root';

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
  ppLog('content', 'persist (debounced)');
  await savePageState(state);
}, 300);

async function persistNow(): Promise<void> {
  ppLog('content', 'persistNow');
  await savePageState(state);
}

function getActiveLayer(): Layer | undefined {
  if (!state.activeLayerId) return undefined;
  return state.layers.find((l) => l.id === state.activeLayerId);
}

function revokeBlobUrl(): void {
  if (blobUrl) {
    ppLog('content', 'revokeBlobUrl', { url: blobUrl.slice(0, 40) });
    URL.revokeObjectURL(blobUrl);
    blobUrl = null;
  }
}

async function loadBlobForLayer(layer: Layer): Promise<void> {
  ppLog('content', 'loadBlobForLayer START', {
    layerId: layer.id,
    blobKey: layer.blobKey,
    name: layer.name,
  });
  revokeBlobUrl();
  const record = await fetchBlobFromExtension(layer.blobKey);
  if (!record) {
    ppError('content', 'loadBlobForLayer: no blob data', { blobKey: layer.blobKey });
    imgEl?.removeAttribute('src');
    return;
  }
  ppLog('content', 'loadBlobForLayer: got blob', {
    bytes: record.data.byteLength,
    mimeType: record.mimeType,
  });
  blobUrl = URL.createObjectURL(new Blob([record.data], { type: record.mimeType }));
  ppLog('content', 'loadBlobForLayer: object URL created', { blobUrl: blobUrl.slice(0, 60) });
  if (imgEl) {
    try {
      await new Promise<void>((resolve, reject) => {
        imgEl!.onload = () => {
          ppLog('content', 'loadBlobForLayer: img.onload', {
            naturalWidth: imgEl!.naturalWidth,
            naturalHeight: imgEl!.naturalHeight,
          });
          resolve();
        };
        imgEl!.onerror = (e) => {
          ppError('content', 'loadBlobForLayer: img.onerror', { event: String(e) });
          reject(new Error('Image failed to load'));
        };
        ppLog('content', 'loadBlobForLayer: setting img.src');
        imgEl!.src = blobUrl!;
      });
    } catch (err) {
      ppError('content', 'loadBlobForLayer: image load failed', { error: String(err) });
    }
  } else {
    ppError('content', 'loadBlobForLayer: imgEl is null!');
  }
  ppLog('content', 'loadBlobForLayer DONE');
}

function applyLayerStyles(layer: Layer): void {
  if (!imgEl || !overlayEl) {
    ppWarn('content', 'applyLayerStyles: missing DOM', { hasImg: !!imgEl, hasOverlay: !!overlayEl });
    return;
  }

  const w = layer.naturalWidth * layer.scale;
  const h = layer.naturalHeight * layer.scale;

  imgEl.style.width = `${w}px`;
  imgEl.style.height = `${h}px`;
  imgEl.style.left = `${layer.x}px`;
  imgEl.style.top = `${layer.y}px`;
  imgEl.style.opacity = String(layer.opacity);
  imgEl.style.display = layer.visible && state.overlayVisible ? 'block' : 'none';
  imgEl.style.pointerEvents = state.clickThrough || layer.locked ? 'none' : 'auto';
  imgEl.style.cursor = layer.locked ? 'default' : 'grab';

  ppLog('content', 'applyLayerStyles', {
    w, h, x: layer.x, y: layer.y,
    opacity: layer.opacity,
    display: imgEl.style.display,
    visible: layer.visible,
    overlayVisible: state.overlayVisible,
    src: imgEl.src ? imgEl.src.slice(0, 50) : '(empty)',
  });
}

function renderOverlay(): void {
  ppLog('content', 'renderOverlay', {
    hasOverlayEl: !!overlayEl,
    layerCount: state.layers.length,
    activeLayerId: state.activeLayerId,
    overlayVisible: state.overlayVisible,
  });
  if (!overlayEl) return;

  const layer = getActiveLayer();
  if (!layer || !state.overlayVisible) {
    ppLog('content', 'renderOverlay: hiding', { hasLayer: !!layer, overlayVisible: state.overlayVisible });
    if (imgEl) imgEl.style.display = 'none';
    overlayEl.style.display = state.overlayVisible ? 'block' : 'none';
    return;
  }

  overlayEl.style.display = 'block';
  applyLayerStyles(layer);
  ppLog('content', 'renderOverlay: shown');
}

async function setState(next: PageState, reloadBlob = true): Promise<void> {
  ppLog('content', 'setState', { layerCount: next.layers.length, reloadBlob });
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
  ppLog('content', 'initState START', { urlKey, href: location.href });
  const saved = await loadPageState(urlKey);
  state = saved ?? createDefaultPageState(urlKey);
  state.urlKey = urlKey;
  ppLog('content', 'initState loaded', {
    fromStorage: !!saved,
    layerCount: state.layers.length,
    activeLayerId: state.activeLayerId,
  });
  const layer = getActiveLayer();
  if (layer) await loadBlobForLayer(layer);
  else revokeBlobUrl();
  renderOverlay();
  ppLog('content', 'initState DONE');
}

function createOverlay(): void {
  if (document.getElementById(ROOT_ID)) {
    ppWarn('content', 'createOverlay: already exists');
    return;
  }

  ppLog('content', 'createOverlay START', { url: location.href });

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
  ppLog('content', 'createOverlay DONE', { hostInDom: !!document.getElementById(ROOT_ID) });
}

function setupDrag(): void {
  if (!imgEl) return;
  ppLog('content', 'setupDrag OK');
  // ... drag handlers unchanged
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
    ppLog('content', 'SPA navigation detected');
    void initState().then(() => {
      chrome.runtime.sendMessage({ type: 'STATE_CHANGED', state }).catch(() => {});
    });
  };

  window.addEventListener('popstate', notifyUrlChange);
  const origPush = history.pushState.bind(history);
  const origReplace = history.replaceState.bind(history);
  history.pushState = (...args) => { origPush(...args); notifyUrlChange(); };
  history.replaceState = (...args) => { origReplace(...args); notifyUrlChange(); };
}

export default defineContentScript({
  matches: ['<all_urls>'],
  runAt: 'document_idle',
  main() {
    if ((globalThis as unknown as { __PP_CS_INIT__?: boolean }).__PP_CS_INIT__) {
      ppWarn('content', 'content script already initialized — skipping duplicate inject');
      return;
    }
    (globalThis as unknown as { __PP_CS_INIT__?: boolean }).__PP_CS_INIT__ = true;

    ppLog('content', '========== CONTENT SCRIPT LOADED ==========', {
      url: location.href,
      readyState: document.readyState,
    });

    createOverlay();
    void initState();
    setupSpaNavigation();

    onMessage('content', (message: MessageType) => {
      if (IGNORED_RUNTIME_MESSAGES.has(message.type)) {
        return undefined;
      }

      ppLog('content', `handler: ${message.type}`);

      switch (message.type) {
        case 'GET_STATE':
          ppLog('content', 'GET_STATE response', { layerCount: state.layers.length });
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
            ppLog('content', 'ADD_LAYER START', {
              layerId: message.layer.id,
              blobKey: message.layer.blobKey,
              name: message.layer.name,
              dims: `${message.layer.naturalWidth}x${message.layer.naturalHeight}`,
              pos: `${message.layer.x},${message.layer.y}`,
            });
            state.layers.push(message.layer);
            state.activeLayerId = message.layer.id;
            state.urlKey = getCurrentUrlKey();
            ppLog('content', 'ADD_LAYER: state updated', { layerCount: state.layers.length });
            await loadBlobForLayer(message.layer);
            renderOverlay();
            await persistNow();
            chrome.runtime.sendMessage({ type: 'STATE_CHANGED', state }).catch(() => {});
            ppLog('content', 'ADD_LAYER DONE');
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
          if (l) patchLayer(message.layerId, { x: l.x + message.dx, y: l.y + message.dy });
          renderOverlay();
          return persistNow().then(() => ({ state }));
        }

        case 'GET_VIEWPORT':
          ppLog('content', 'GET_VIEWPORT', { w: window.innerWidth, h: window.innerHeight });
          return { width: window.innerWidth, height: window.innerHeight };

        case 'URL_CHANGED':
          ppLog('content', 'URL_CHANGED', { newKey: message.urlKey, currentKey: state.urlKey });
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
