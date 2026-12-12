// The app's token: what lets this page approve, delete and change settings (`X-Duet-Token`). It
// arrives once, as `?token=…` on the link the server prints or on the page the desktop app opens,
// as today. It's kept for the next page load and taken out of the address bar, so it isn't left
// in history, a bookmark or a shared link. Never log it.

const key = 'duet-token';

/** Takes the token out of the address, keeps it, and gives back the one this page should use. */
export function takeToken(): string | null {
  const url = new URL(window.location.href);
  if (url.searchParams.has('token')) {
    const given = url.searchParams.get('token') ?? '';
    url.searchParams.delete('token');
    window.history.replaceState(window.history.state, '', url.pathname + url.search + url.hash);
    if (given) {
      try {
        localStorage.setItem(key, given);
      } catch {
        // Storage can be off. The token still works for this page.
      }
      return given;
    }
  }
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

/** The client's `auth` hook: the token for the app's own header, `X-Duet-Token`, and no other. */
export const authFor =
  (token: string | null) =>
  ({ type, name }: { type: string; name?: string }): string | undefined =>
    type === 'apiKey' && name === 'X-Duet-Token' && token ? token : undefined;
