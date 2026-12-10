import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  clearAccessToken,
  getAccessToken,
  registerUnauthorizedHandler,
  setAccessToken,
} from '@/api/client';

describe('in-memory token management', () => {
  afterEach(() => {
    clearAccessToken();
    window.localStorage.clear();
    window.sessionStorage.clear();
  });

  it('stores JWT in memory only and never writes to localStorage or sessionStorage', () => {
    setAccessToken('header.payload.sig');
    expect(getAccessToken()).toBe('header.payload.sig');
    expect(window.localStorage.length).toBe(0);
    expect(window.sessionStorage.length).toBe(0);

    clearAccessToken();
    expect(getAccessToken()).toBeNull();
  });

  it('registers and unregisters unauthorized handler cleanly', () => {
    const handler = vi.fn();
    const unregister = registerUnauthorizedHandler(handler);
    unregister();
    expect(handler).not.toHaveBeenCalled();
  });
});
