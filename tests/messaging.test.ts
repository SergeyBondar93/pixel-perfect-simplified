import { describe, expect, it, vi } from 'vitest';
import { onMessage } from '@/lib/messaging';

describe('messaging onMessage', () => {
  it('passes through unhandled messages without sendResponse', () => {
    const listener = vi.mocked(chrome.runtime.onMessage.addListener);
    onMessage('background', () => undefined);
    expect(listener).toHaveBeenCalled();
    const handler = listener.mock.calls[0]![0] as (
      msg: unknown,
      sender: unknown,
      sendResponse: (r: unknown) => void,
    ) => boolean;

    const sendResponse = vi.fn();
    const result = handler({ type: 'UNKNOWN' }, {}, sendResponse);
    expect(result).toBe(false);
    expect(sendResponse).not.toHaveBeenCalled();
  });

  it('responds synchronously to handled messages', () => {
    const listener = vi.mocked(chrome.runtime.onMessage.addListener);
    onMessage('content', (msg) => {
      if (msg.type === 'GET_VIEWPORT') return { width: 100, height: 200 };
      return undefined;
    });

    const handler = listener.mock.calls.at(-1)![0] as (
      msg: { type: string },
      sender: unknown,
      sendResponse: (r: unknown) => void,
    ) => boolean;

    const sendResponse = vi.fn();
    const result = handler({ type: 'GET_VIEWPORT' }, {}, sendResponse);
    expect(result).toBe(true);
    expect(sendResponse).toHaveBeenCalledWith({ width: 100, height: 200 });
  });

  it('responds asynchronously to promises', async () => {
    const listener = vi.mocked(chrome.runtime.onMessage.addListener);
    onMessage('background', () => Promise.resolve({ ok: true }));

    const handler = listener.mock.calls.at(-1)![0] as (
      msg: unknown,
      sender: unknown,
      sendResponse: (r: unknown) => void,
    ) => boolean;

    const sendResponse = vi.fn();
    const result = handler({ type: 'REQUEST_BLOB', blobKey: 'x' }, {}, sendResponse);
    expect(result).toBe(true);
    await vi.waitFor(() => expect(sendResponse).toHaveBeenCalledWith({ ok: true }));
  });
});
