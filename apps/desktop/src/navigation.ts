// What the window may show. It only ever shows duet-lite's own page, which holds the app token:
// anything else would be a page that could act as the user. Links out open in the default browser.

/** Whether `url` is a page of the app itself, at `appOrigin`. */
export function isAppPage(url: string, appOrigin: string): boolean {
  return parse(url)?.origin === appOrigin;
}

/** Whether `url` shows `place`, a page such as `#/t/12`, or a page under it such as `#/t/12/c/5`. */
export function showsPlace(url: string, place: string): boolean {
  const hash = parse(url)?.hash;
  return hash === place || (hash?.startsWith(`${place}/`) ?? false);
}

/** Whether `url` is one to hand to the default browser or mail app. Never a file, or an app's own scheme. */
export function opensOutside(url: string): boolean {
  const protocol = parse(url)?.protocol;
  return protocol === 'https:' || protocol === 'http:' || protocol === 'mailto:';
}

/** The page the window opens first: the app at `hash`, with the token for the page to take and hide. */
export function firstPage(appUrl: string, token: string, hash = ''): string {
  const url = new URL(appUrl);
  url.searchParams.set('token', token);
  url.hash = hash;
  return url.toString();
}

/**
 * A later page: the token isn't needed again, since the app kept it. The app takes the token out of
 * its address, so only the hash differs and the page doesn't reload, keeping whatever is being typed.
 */
export function laterPage(appUrl: string, hash: string): string {
  const url = new URL(appUrl);
  url.hash = hash;
  return url.toString();
}

function parse(url: string): URL | null {
  try {
    return new URL(url);
  } catch {
    return null;
  }
}
