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

export function onMessage(
  handler: (
    message: MessageType,
    sender: chrome.runtime.MessageSender,
  ) => Promise<unknown> | unknown,
): void {
  chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
    const result = handler(message as MessageType, sender);
    if (result instanceof Promise) {
      result.then(sendResponse).catch((err) => sendResponse({ error: String(err) }));
      return true;
    }
    sendResponse(result);
    return false;
  });
}

export async function getActiveTab(): Promise<chrome.tabs.Tab | undefined> {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  return tab;
}

export async function getTabViewport(tabId: number): Promise<{ width: number; height: number }> {
  const response = await sendToTab(tabId, { type: 'GET_VIEWPORT' }) as { width: number; height: number };
  return response ?? { width: 1920, height: 1080 };
}
