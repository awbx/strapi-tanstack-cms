/**
 * The autosave's decisions: what a failed save means and when to try
 * again (network trouble and server errors retry with backoff; a refused
 * definition waits for the next edit; a conflict asks the editor).
 */
export type SaveFailure = 'conflict' | 'invalid' | 'retry' | 'forbidden';

export const AUTOSAVE_MS = 1200;
export const RETRY_MAX_MS = 30_000;

export function classifySaveFailure(status: number | undefined, code: string | undefined): SaveFailure {
  if (status === 409 && code === 'CONFLICT') return 'conflict';
  if (status === 401 || status === 403) return 'forbidden';
  if (status === 400 || status === 413 || status === 422) return 'invalid';
  // No answer (offline, timeout), 408, 429, 5xx: try again.
  return 'retry';
}

/** 2 s, 4 s, 8 s… up to 30 s. */
export const retryDelay = (attempt: number) => Math.min(RETRY_MAX_MS, 2000 * 2 ** Math.max(0, attempt - 1));
