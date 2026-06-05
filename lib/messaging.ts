import type { MessageType } from './types';

export function sendToTab<T extends MessageType>(
  tabId: number,
  message: T,
): Promise<unknown> {
  return chrome.tabs.sendMessage(tabId, message);
}

export function sendRuntime<T extends MessageType>(
  message: T,
): Promise<unknown> {
  return chrome.runtime.sendMessage(message);
}

/**
 * Register a runtime message handler.
 * Return `undefined` (sync) for messages this context should NOT handle —
 * allows other listeners (e.g. background) to respond.
 */
export function onMessage(
  handler: (
    message: MessageType,
    sender: chrome.runtime.MessageSender,
  ) => Promise<unknown> | unknown,
): void {
  chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
    let handled = false;

    try {
      const result = handler(message as MessageType, sender);

      if (result === undefined) {
        return false;
      }

      handled = true;

      if (result instanceof Promise) {
        result
          .then((value) => {
            if (value !== undefined) sendResponse(value);
          })
          .catch((err) => sendResponse({ error: String(err) }));
        return true;
      }

      sendResponse(result);
      return true;
    } catch (err) {
      if (!handled) return false;
      sendResponse({ error: String(err) });
      return true;
    }
  });
}

export async function getActiveTab(): Promise<chrome.tabs.Tab | undefined> {
  // Side panel keeps focus; lastFocusedWindow returns the browser window with the page tab.
  const [tab] = await chrome.tabs.query({ active: true, lastFocusedWindow: true });
  return tab;
}

export async function ensureContentScript(tabId: number): Promise<void> {
  try {
    await sendToTab(tabId, { type: 'GET_VIEWPORT' });
  } catch {
    await chrome.scripting.executeScript({
      target: { tabId },
      files: ['content-scripts/content.js'],
    });
    await chrome.scripting.insertCSS({
      target: { tabId },
      files: ['content-scripts/content.css'],
    }).catch(() => {});
  }
}

export async function getTabViewport(tabId: number): Promise<{ width: number; height: number }> {
  await ensureContentScript(tabId);
  const response = await sendToTab(tabId, { type: 'GET_VIEWPORT' }) as {
    width: number;
    height: number;
  };
  return response ?? { width: 1920, height: 1080 };
}

export async function sendToContentTab(
  tabId: number,
  message: MessageType,
): Promise<unknown> {
  await ensureContentScript(tabId);
  return sendToTab(tabId, message);
}
