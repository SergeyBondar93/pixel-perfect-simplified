import { deleteBlob, getBlob } from '@/lib/storage';
import { onMessage } from '@/lib/messaging';
import type { MessageType } from '@/lib/types';

export default defineBackground(() => {
  chrome.sidePanel
    .setPanelBehavior({ openPanelOnActionClick: true })
    .catch(console.error);

  chrome.runtime.onInstalled.addListener(() => {
    chrome.sidePanel.setOptions({ enabled: true }).catch(console.error);
  });

  chrome.tabs.onActivated.addListener(async ({ tabId }) => {
    try {
      await chrome.sidePanel.setOptions({ tabId, path: 'sidepanel.html', enabled: true });
    } catch {
      // tab may not support side panel
    }
  });

  chrome.tabs.onUpdated.addListener(async (tabId, changeInfo) => {
    if (changeInfo.status === 'complete' || changeInfo.url) {
      try {
        await chrome.sidePanel.setOptions({ tabId, path: 'sidepanel.html', enabled: true });
        if (changeInfo.url) {
          const parsed = new URL(changeInfo.url);
          await chrome.tabs.sendMessage(tabId, {
            type: 'URL_CHANGED',
            urlKey: `${parsed.origin}${parsed.pathname}${parsed.search}`,
          }).catch(() => {});
        }
      } catch {
        // content script not ready
      }
    }
  });

  onMessage((message: MessageType) => {
    switch (message.type) {
      case 'REQUEST_BLOB': {
        return (async () => {
          const record = await getBlob(message.blobKey);
          if (!record) return { error: 'not found' };
          const data = await record.blob.arrayBuffer();
          return { data, mimeType: record.mimeType };
        })();
      }
      case 'DELETE_BLOB':
        return deleteBlob(message.blobKey).then(() => ({ ok: true }));
      default:
        return undefined;
    }
  });
});
