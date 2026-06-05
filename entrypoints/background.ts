import { deleteBlob, getBlob } from '@/lib/storage';
import { onMessage } from '@/lib/messaging';
import type { MessageType } from '@/lib/types';
import { arrayBufferToBase64 } from '@/lib/thumbnail';
import { ppError, ppLog } from '@/lib/logger';

export default defineBackground(() => {
  ppLog('background', 'service worker started');

  chrome.sidePanel
    .setPanelBehavior({ openPanelOnActionClick: true })
    .then(() => ppLog('background', 'sidePanel.setPanelBehavior OK'))
    .catch((e) => ppError('background', 'sidePanel.setPanelBehavior FAIL', { error: String(e) }));

  chrome.runtime.onInstalled.addListener(() => {
    ppLog('background', 'onInstalled');
    chrome.sidePanel.setOptions({ enabled: true })
      .then(() => ppLog('background', 'sidePanel enabled'))
      .catch((e) => ppError('background', 'sidePanel enable FAIL', { error: String(e) }));
  });

  chrome.tabs.onActivated.addListener(async ({ tabId }) => {
    ppLog('background', 'tabs.onActivated', { tabId });
    try {
      await chrome.sidePanel.setOptions({ tabId, path: 'sidepanel.html', enabled: true });
    } catch (e) {
      ppError('background', 'sidePanel.setOptions on activate FAIL', { tabId, error: String(e) });
    }
  });

  chrome.tabs.onUpdated.addListener(async (tabId, changeInfo) => {
    if (changeInfo.status === 'complete' || changeInfo.url) {
      ppLog('background', 'tabs.onUpdated', { tabId, status: changeInfo.status, url: changeInfo.url });
      try {
        await chrome.sidePanel.setOptions({ tabId, path: 'sidepanel.html', enabled: true });
        if (changeInfo.url) {
          const parsed = new URL(changeInfo.url);
          await chrome.tabs.sendMessage(tabId, {
            type: 'URL_CHANGED',
            urlKey: `${parsed.origin}${parsed.pathname}${parsed.search}`,
          }).catch((e) => {
            ppError('background', 'URL_CHANGED sendMessage FAIL', { tabId, error: String(e) });
          });
        }
      } catch (e) {
        ppError('background', 'tabs.onUpdated handler FAIL', { tabId, error: String(e) });
      }
    }
  });

  onMessage('background', (message: MessageType) => {
    switch (message.type) {
      case 'REQUEST_BLOB': {
        ppLog('background', 'REQUEST_BLOB handler start', { blobKey: message.blobKey });
        return (async () => {
          const record = await getBlob(message.blobKey);
          if (!record) {
            ppError('background', 'REQUEST_BLOB: blob not in IndexedDB', { blobKey: message.blobKey });
            return { error: 'not found' };
          }
          const data = await record.blob.arrayBuffer();
          ppLog('background', 'REQUEST_BLOB: returning blob', {
            blobKey: message.blobKey,
            bytes: data.byteLength,
            mimeType: record.mimeType,
          });
          return { dataBase64: arrayBufferToBase64(data), mimeType: record.mimeType };
        })();
      }
      case 'DELETE_BLOB':
        ppLog('background', 'DELETE_BLOB', { blobKey: message.blobKey });
        return deleteBlob(message.blobKey).then(() => ({ ok: true }));
      default:
        return undefined;
    }
  });
});
