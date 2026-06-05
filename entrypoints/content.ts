import './overlay.css';
import type { Layer, MessageType, PageState } from '@/lib/types';
import { createDefaultPageState } from '@/lib/types';
import { getCurrentUrlKey } from '@/lib/url-key';
import { debounce, fetchBlobFromExtension, deleteBlobViaExtension, loadPageState, savePageState } from '@/lib/storage';
import { onMessage } from '@/lib/messaging';
import { ppError, ppLog, ppWarn } from '@/lib/logger';
import { resolveOverlayImageSrc } from '@/lib/image-data-url';
import {
  buildOverlayImageStyles,
  fitLayerToViewportWidth,
  OVERLAY_SHADOW_CSS,
  resetLayerInViewport,
} from '@/lib/overlay-geometry';
import {
  addLayerToState,
  getActiveLayerFromState,
  IGNORED_RUNTIME_MESSAGES,
  patchLayerInState,
  removeLayerFromState,
} from '@/lib/content-state';

const ROOT_ID = 'pixel-perfect-root';

let state: PageState = createDefaultPageState(getCurrentUrlKey());
let shadowRoot: ShadowRoot | null = null;
let overlayEl: HTMLDivElement | null = null;
let imgEl: HTMLImageElement | null = null;
let imageSrc = '';
let revokeImageSrc: (() => void) | null = null;

function revokeCurrentImageSrc(): void {
  if (revokeImageSrc) {
    revokeImageSrc();
    revokeImageSrc = null;
  }
  imageSrc = '';
}

const persist = debounce(async () => {
  ppLog('content', 'persist (debounced)');
  await savePageState(state);
}, 300);

async function persistNow(): Promise<void> {
  ppLog('content', 'persistNow');
  await savePageState(state);
}

function getActiveLayer(): Layer | undefined {
  return getActiveLayerFromState(state);
}

async function loadImageSrc(src: string): Promise<void> {
  if (!imgEl) {
    ppError('content', 'loadImageSrc: imgEl is null');
    return;
  }
  imageSrc = src;
  await new Promise<void>((resolve, reject) => {
    imgEl!.onload = () => {
      ppLog('content', 'img.onload', {
        naturalWidth: imgEl!.naturalWidth,
        naturalHeight: imgEl!.naturalHeight,
        srcPrefix: src.slice(0, 40),
      });
      resolve();
    };
    imgEl!.onerror = () => {
      ppError('content', 'img.onerror', { srcPrefix: src.slice(0, 40) });
      reject(new Error('Image failed to load'));
    };
    imgEl!.src = src;
  });
}

async function loadBlobForLayer(layer: Layer): Promise<void> {
  ppLog('content', 'loadBlobForLayer START', { layerId: layer.id, blobKey: layer.blobKey });
  revokeCurrentImageSrc();

  const record = await fetchBlobFromExtension(layer.blobKey);
  if (!record) {
    ppError('content', 'loadBlobForLayer: blob not found in IndexedDB', { blobKey: layer.blobKey });
    imgEl?.removeAttribute('src');
    return;
  }

  try {
    const { src, revoke, method } = resolveOverlayImageSrc(record.data, record.mimeType);
    ppLog('content', 'loadBlobForLayer: full-res source', {
      bytes: record.data.byteLength,
      method,
      mimeType: record.mimeType,
    });
    revokeImageSrc = revoke;
    await loadImageSrc(src);

    // Sync stored dimensions with actual loaded image (fixes legacy layers)
    if (imgEl && (imgEl.naturalWidth !== layer.naturalWidth || imgEl.naturalHeight !== layer.naturalHeight)) {
      ppLog('content', 'loadBlobForLayer: syncing natural dimensions', {
        stored: `${layer.naturalWidth}x${layer.naturalHeight}`,
        actual: `${imgEl.naturalWidth}x${imgEl.naturalHeight}`,
      });
      const idx = state.layers.findIndex((l) => l.id === layer.id);
      if (idx !== -1) {
        state.layers[idx] = {
          ...state.layers[idx]!,
          naturalWidth: imgEl.naturalWidth,
          naturalHeight: imgEl.naturalHeight,
        };
      }
    }
    ppLog('content', 'loadBlobForLayer DONE');
  } catch (err) {
    ppError('content', 'loadBlobForLayer failed', { error: String(err) });
    imgEl?.removeAttribute('src');
    revokeCurrentImageSrc();
  }
}

function applyLayerStyles(layer: Layer): void {
  if (!imgEl || !overlayEl) {
    ppWarn('content', 'applyLayerStyles: missing DOM', { hasImg: !!imgEl, hasOverlay: !!overlayEl });
    return;
  }
  const styles = buildOverlayImageStyles(layer, state.overlayVisible, state.clickThrough);
  Object.assign(imgEl.style, styles);
  ppLog('content', 'applyLayerStyles', { ...styles, hasSrc: !!imageSrc });
}

function renderOverlay(): void {
  ppLog('content', 'renderOverlay', {
    hasOverlayEl: !!overlayEl,
    hasImgEl: !!imgEl,
    layerCount: state.layers.length,
    activeLayerId: state.activeLayerId,
    overlayVisible: state.overlayVisible,
    imageSrc: imageSrc.slice(0, 30),
  });
  if (!overlayEl) return;

  const layer = getActiveLayer();
  if (!layer || !state.overlayVisible || !imageSrc) {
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
    imgEl?.removeAttribute('src');
    revokeCurrentImageSrc();
  }
  renderOverlay();
  await persist();
  chrome.runtime.sendMessage({ type: 'STATE_CHANGED', state }).catch(() => {});
}

async function initState(): Promise<void> {
  const urlKey = getCurrentUrlKey();
  ppLog('content', 'initState START', { urlKey });
  const saved = await loadPageState(urlKey);
  state = saved ?? createDefaultPageState(urlKey);
  state.urlKey = urlKey;
  const layer = getActiveLayer();
  if (layer) await loadBlobForLayer(layer);
  else {
    imgEl?.removeAttribute('src');
    imageSrc = '';
  }
  renderOverlay();
}

function mountOverlayHost(): HTMLElement {
  const existing = document.getElementById(ROOT_ID);
  if (existing) return existing;

  const host = document.createElement('div');
  host.id = ROOT_ID;
  // Append to body — more reliable on complex pages (Google, etc.)
  (document.body ?? document.documentElement).appendChild(host);
  return host;
}

function createOverlay(): void {
  if (shadowRoot) {
    ppWarn('content', 'createOverlay: already initialized');
    return;
  }

  ppLog('content', 'createOverlay START', { url: location.href });
  const host = mountOverlayHost();

  shadowRoot = host.attachShadow({ mode: 'open' });

  const style = document.createElement('style');
  style.textContent = OVERLAY_SHADOW_CSS;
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
  ppLog('content', 'createOverlay DONE');
}

function setupDrag(): void {
  if (!imgEl) return;
  let dragging = false;
  let startX = 0;
  let startY = 0;
  let layerStartX = 0;
  let layerStartY = 0;
  let activeId: string | null = null;

  imgEl.addEventListener('pointerdown', (e) => {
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
  });

  imgEl.addEventListener('pointermove', (e) => {
    if (!dragging || !activeId) return;
    const layer = state.layers.find((l) => l.id === activeId);
    if (!layer) return;
    layer.x = layerStartX + (e.clientX - startX);
    layer.y = layerStartY + (e.clientY - startY);
    applyLayerStyles(layer);
  });

  const endDrag = (e: PointerEvent) => {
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

  imgEl.addEventListener('pointerup', endDrag);
  imgEl.addEventListener('pointercancel', endDrag);
}

function setupKeyboard(): void {
  window.addEventListener('keydown', (e) => {
    if (!shadowRoot) return;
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
    chrome.runtime.sendMessage({ type: 'LAYER_MOVED', layerId: layer.id, x: layer.x, y: layer.y }).catch(() => {});
    e.preventDefault();
  });
}

function setupSpaNavigation(): void {
  const notify = () => {
    void initState().then(() => {
      chrome.runtime.sendMessage({ type: 'STATE_CHANGED', state }).catch(() => {});
    });
  };
  window.addEventListener('popstate', notify);
  const push = history.pushState.bind(history);
  const replace = history.replaceState.bind(history);
  history.pushState = (...a) => { push(...a); notify(); };
  history.replaceState = (...a) => { replace(...a); notify(); };
}

export default defineContentScript({
  matches: ['<all_urls>'],
  runAt: 'document_idle',
  main() {
    if ((globalThis as { __PP_CS_INIT__?: boolean }).__PP_CS_INIT__) {
      ppWarn('content', 'duplicate init skipped');
      return;
    }
    (globalThis as { __PP_CS_INIT__?: boolean }).__PP_CS_INIT__ = true;

    ppLog('content', '========== CONTENT SCRIPT LOADED ==========', { url: location.href });

    createOverlay();
    void initState();
    setupSpaNavigation();

    onMessage('content', (message: MessageType) => {
      if (IGNORED_RUNTIME_MESSAGES.has(message.type)) return undefined;

      switch (message.type) {
        case 'GET_STATE':
          return { state };

        case 'SET_STATE':
          return setState(message.state).then(() => ({ state }));

        case 'UPDATE_LAYER':
          state = patchLayerInState(state, message.layerId, message.patch);
          renderOverlay();
          return persistNow().then(() => {
            chrome.runtime.sendMessage({ type: 'STATE_CHANGED', state }).catch(() => {});
            return { state };
          });

        case 'SET_ACTIVE_LAYER':
          state = { ...state, activeLayerId: message.layerId };
          return (async () => {
            const layer = getActiveLayer();
            if (layer) await loadBlobForLayer(layer);
            else { imgEl?.removeAttribute('src'); revokeCurrentImageSrc(); }
            renderOverlay();
            await persistNow();
            return { state };
          })();

        case 'ADD_LAYER':
          return (async () => {
            state = addLayerToState(state, message.layer, getCurrentUrlKey());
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
            state = removeLayerFromState(state, message.layerId);
            const active = getActiveLayer();
            if (active) await loadBlobForLayer(active);
            else { imgEl?.removeAttribute('src'); revokeCurrentImageSrc(); }
            renderOverlay();
            await persistNow();
            return { state };
          })();

        case 'TOGGLE_OVERLAY':
          state = { ...state, overlayVisible: message.visible };
          renderOverlay();
          return persistNow().then(() => ({ state }));

        case 'TOGGLE_CLICK_THROUGH':
          state = { ...state, clickThrough: message.enabled };
          renderOverlay();
          return persistNow().then(() => ({ state }));

        case 'FIT_WIDTH': {
          const layer = state.layers.find((l) => l.id === message.layerId);
          if (layer) {
            state = patchLayerInState(state, message.layerId, fitLayerToViewportWidth(
              layer, window.innerWidth, window.innerHeight,
            ));
          }
          renderOverlay();
          return persistNow().then(() => ({ state }));
        }

        case 'RESET_POSITION': {
          const layer = state.layers.find((l) => l.id === message.layerId);
          if (layer) {
            state = patchLayerInState(state, message.layerId, resetLayerInViewport(
              layer, window.innerWidth, window.innerHeight,
            ));
          }
          renderOverlay();
          return persistNow().then(() => ({ state }));
        }

        case 'NUDGE': {
          const l = state.layers.find((x) => x.id === message.layerId);
          if (l) state = patchLayerInState(state, message.layerId, { x: l.x + message.dx, y: l.y + message.dy });
          renderOverlay();
          return persistNow().then(() => ({ state }));
        }

        case 'GET_VIEWPORT':
          return { width: window.innerWidth, height: window.innerHeight };

        case 'URL_CHANGED':
          if (message.urlKey !== state.urlKey) return initState().then(() => ({ state }));
          return { state };

        default:
          return undefined;
      }
    });
  },
});
