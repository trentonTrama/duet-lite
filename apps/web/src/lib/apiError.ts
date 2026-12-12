/**
 * What to tell the user when a call fails. The API answers with `{ error: { message } }`, written
 * to be shown; anything else (no network, a crash) gets the fallback.
 */
export function apiErrorMessage(error: unknown, fallback = 'Something went wrong. Try again.') {
  if (typeof error === 'object' && error !== null && 'error' in error) {
    const inner = error.error;
    if (typeof inner === 'object' && inner !== null && 'message' in inner) {
      const { message } = inner;
      if (typeof message === 'string' && message) return message;
    }
  }
  return fallback;
}

/** Whether a call failed because what it asked for isn't there. */
export function isNotFound(error: unknown) {
  if (typeof error !== 'object' || error === null || !('error' in error)) return false;
  const inner = error.error;
  return (
    typeof inner === 'object' && inner !== null && 'code' in inner && inner.code === 'not_found'
  );
}

/**
 * A query's `retry`: what isn't there won't be on a second try, so say so at once. Anything else
 * is tried again, as by default.
 */
export const retryUnlessNotFound = (count: number, error: unknown) =>
  !isNotFound(error) && count < 3;
