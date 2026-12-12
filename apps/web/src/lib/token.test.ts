// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest';
import { authFor, takeToken } from './token.ts';

afterEach(() => {
  localStorage.clear();
  window.history.replaceState(null, '', '/');
});

describe('takeToken', () => {
  it('takes the token out of the address, keeps the rest, and keeps the token', () => {
    window.history.replaceState(null, '', '/?token=abc&w=2#/c');
    expect(takeToken()).toBe('abc');
    expect(window.location.search).toBe('?w=2');
    expect(window.location.hash).toBe('#/c');
    expect(localStorage.getItem('duet-token')).toBe('abc');
  });

  it('uses the kept token on a later load', () => {
    localStorage.setItem('duet-token', 'kept');
    window.history.replaceState(null, '', '/#/');
    expect(takeToken()).toBe('kept');
  });

  it('takes an empty token out of the address too, and falls back to the kept one', () => {
    localStorage.setItem('duet-token', 'kept');
    window.history.replaceState(null, '', '/?token=#/');
    expect(takeToken()).toBe('kept');
    expect(window.location.search).toBe('');
  });

  it('has none until one is given', () => {
    expect(takeToken()).toBeNull();
  });
});

describe('authFor', () => {
  it('gives the token for the app’s own scheme only', () => {
    const auth = authFor('abc');
    expect(auth({ type: 'apiKey', name: 'X-Duet-Token' })).toBe('abc');
    expect(auth({ type: 'apiKey', name: 'X-Other' })).toBeUndefined();
    expect(auth({ type: 'http' })).toBeUndefined();
    expect(authFor(null)({ type: 'apiKey', name: 'X-Duet-Token' })).toBeUndefined();
  });
});
