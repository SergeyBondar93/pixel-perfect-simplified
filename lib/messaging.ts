import type { MessageType } from './types';
import { ppError, ppLog, ppWarn } from './logger';

export function sendToTab<T extends MessageType>(
  tabId: number,
  message: T,
): Promise<unknown> {
  ppLog('messaging', `sendToTab → tabId=${tabId}`, { type: message.type, message });
  return chrome.tabs.sendMessage(tabId, message).then(
    (res) => {
      ppLog('messaging', `sendToTab ← tabId=${tabId} OK`, { type: message.type, response: res });
      return res;
    },
    (err) => {
      ppError('messaging', `sendToTab ← tabId=${tabId} FAIL`, { type: message.type, error: String(err) });
      throw err;
    },
  );
}

export function sendRuntime<T extends MessageType>(
  message: T,
): Promise<unknown> {
  ppLog('messaging', 'sendRuntime →', { type: message.type, message });
  return chrome.runtime.sendMessage(message).then(
    (res) => {
      ppLog('messaging', 'sendRuntime ← OK', { type: message.type, response: summarizeResponse(res) });
      return res;
    },
    (err) => {
      ppError('messaging', 'sendRuntime ← FAIL', { type: message.type, error: String(err) });
      throw err;
    },
  );
}

function summarizeResponse(res: unknown): unknown {
  if (!res || typeof res !== 'object') return res;
  const r = res as Record<string, unknown>;
  if (r.data instanceof ArrayBuffer) {
    return { ...r, data: `ArrayBuffer(${r.data.byteLength}b)` };
  }
  if (r.state && typeof r.state === 'object') {
    const s = r.state as { layers?: unknown[]; activeLayerId?: string | null };
    return { ...r, state: { ...s, layers: `[${s.layers?.length ?? 0} layers]` } };
  }
  return res;
}

export function onMessage(
  ctx: 'background' | 'content' | 'sidepanel',
  handler: (
    message: MessageType,
    sender: chrome.runtime.MessageSender,
  ) => Promise<unknown> | unknown,
): void {
  ppLog('messaging', `onMessage registered in ${ctx}`);
  chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
    ppLog('messaging', `onMessage received in ${ctx}`, {
      type: (message as MessageType).type,
      sender: { tabId: sender.tab?.id, url: sender.tab?.url, id: sender.id },
    });

    let handled = false;

    try {
      const result = handler(message as MessageType, sender);

      if (result === undefined) {
        ppLog('messaging', `onMessage in ${ctx}: not handled (pass-through)`, { type: (message as MessageType).type });
        return false;
      }

      handled = true;

      if (result instanceof Promise) {
        result
          .then((value) => {
            ppLog('messaging', `onMessage in ${ctx}: async response`, {
              type: (message as MessageType).type,
              response: summarizeResponse(value),
            });
            if (value !== undefined) sendResponse(value);
          })
          .catch((err) => {
            ppError('messaging', `onMessage in ${ctx}: async error`, { type: (message as MessageType).type, error: String(err) });
            sendResponse({ error: String(err) });
          });
        return true;
      }

      ppLog('messaging', `onMessage in ${ctx}: sync response`, {
        type: (message as MessageType).type,
        response: summarizeResponse(result),
      });
      sendResponse(result);
      return true;
    } catch (err) {
      if (!handled) {
        ppWarn('messaging', `onMessage in ${ctx}: sync throw before handle`, { error: String(err) });
        return false;
      }
      ppError('messaging', `onMessage in ${ctx}: sync error`, { error: String(err) });
      sendResponse({ error: String(err) });
      return true;
    }
  });
}

export async function getActiveTab(): Promise<chrome.tabs.Tab | undefined> {
  const [tab] = await chrome.tabs.query({ active: true, lastFocusedWindow: true });
  ppLog('messaging', 'getActiveTab', { tabId: tab?.id, url: tab?.url });
  return tab;
}

export async function ensureContentScript(tabId: number): Promise<void> {
  ppLog('messaging', `ensureContentScript: ping tabId=${tabId}`);
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      const res = await sendToTab(tabId, { type: 'GET_VIEWPORT' });
      ppLog('messaging', `ensureContentScript: already injected tabId=${tabId}`, res);
      return;
    } catch (err) {
      ppWarn('messaging', `ensureContentScript: ping attempt ${attempt + 1} failed`, { error: String(err) });
      if (attempt < 2) {
        await new Promise((r) => setTimeout(r, 150 * (attempt + 1)));
      }
    }
  }

  ppWarn('messaging', `ensureContentScript: injecting tabId=${tabId}`);
  try {
    await chrome.scripting.executeScript({
      target: { tabId },
      files: ['content-scripts/content.js'],
    });
    ppLog('messaging', `ensureContentScript: executeScript done tabId=${tabId}`);
  } catch (err) {
    // Already injected via manifest — ping again after brief wait
    ppWarn('messaging', 'ensureContentScript: executeScript skipped/failed, retry ping', { error: String(err) });
  }

  await chrome.scripting.insertCSS({
    target: { tabId },
    files: ['content-scripts/content.css'],
  }).catch(() => {});

  const res = await sendToTab(tabId, { type: 'GET_VIEWPORT' });
  ppLog('messaging', `ensureContentScript: post-inject ping OK tabId=${tabId}`, res);
}

export async function getTabViewport(tabId: number): Promise<{ width: number; height: number }> {
  ppLog('messaging', `getTabViewport tabId=${tabId}`);
  await ensureContentScript(tabId);
  const response = await sendToTab(tabId, { type: 'GET_VIEWPORT' }) as {
    width: number;
    height: number;
  };
  ppLog('messaging', `getTabViewport result tabId=${tabId}`, response);
  return response ?? { width: 1920, height: 1080 };
}

export async function sendToContentTab(
  tabId: number,
  message: MessageType,
): Promise<unknown> {
  ppLog('messaging', `sendToContentTab start tabId=${tabId}`, { type: message.type });
  await ensureContentScript(tabId);
  return sendToTab(tabId, message);
}
