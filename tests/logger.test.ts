import { describe, expect, it, vi } from 'vitest';
import { ppLog, ppWarn, ppError } from '@/lib/logger';

describe('logger', () => {
  it('ppLog writes to console.log with PP prefix', () => {
    const spy = vi.spyOn(console, 'log').mockImplementation(() => {});
    ppLog('storage', 'test step', { a: 1 });
    expect(spy).toHaveBeenCalled();
    expect(String(spy.mock.calls[0]![0])).toContain('[PP]:storage');
    expect(String(spy.mock.calls[0]![0])).toContain('test step');
    spy.mockRestore();
  });

  it('ppWarn and ppError use correct methods', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    ppWarn('content', 'warn');
    ppError('background', 'err');
    expect(warn).toHaveBeenCalled();
    expect(error).toHaveBeenCalled();
    warn.mockRestore();
    error.mockRestore();
  });
});
