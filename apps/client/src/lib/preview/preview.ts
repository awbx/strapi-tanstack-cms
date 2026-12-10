/**
 * Strapi's Preview on the site: the admin's preview pane frames
 * /api/preview?path=…&signature=…, which puts the browser into preview mode
 * (a signed httpOnly cookie) and redirects to the page. In preview mode the
 * page, article and event routes load their document as the editor sees it
 * (draft or published, in the editor's locale), fetched by the server with a
 * read-only API token. See README "Preview".
 */
import { PREVIEW_EXIT_PATH, type PreviewStatus } from '@cms/shared/preview'

export { PREVIEW_ENTRY_PATH, PREVIEW_EXIT_PATH, PREVIEW_TTL_SECONDS, type PreviewStatus } from '@cms/shared/preview'

export const PREVIEW_COOKIE = 'cms_preview'

/** What preview mode shows: sent to the browser (no secret in it). */
export interface PreviewState {
  status: PreviewStatus
  locale?: string
}

/** The documents preview can load, by the slug in their route. */
export type PreviewKind = 'page' | 'article' | 'event'

/*
 * A path on this site only: no scheme, no `//host` or `/\host`, no control
 * characters or backslashes (browsers read `\` as `/`). Keeps the preview
 * entry and exit from redirecting anywhere else.
 */
export function isLocalPath(value: string) {
  if (!value.startsWith('/') || value.startsWith('//')) return false
  if (/[\\\u0000-\u001f\u007f]/.test(value)) return false
  try {
    return new URL(value, 'http://site.invalid').origin === 'http://site.invalid'
  } catch {
    return false
  }
}

/** Where to leave preview mode from `path` (back to the same page). */
export function previewExitHref(path: string) {
  return `${PREVIEW_EXIT_PATH}?${new URLSearchParams({ path })}`
}
