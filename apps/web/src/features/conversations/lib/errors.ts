// A failed call throws the API's error body, or the network's own error when there was no answer.
export const isNotFound = (error: unknown) =>
  typeof error === 'object' &&
  error !== null &&
  'error' in error &&
  (error as { error: { code?: unknown } }).error.code === 'not_found';
