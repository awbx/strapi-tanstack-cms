/**
 * Links an editor puts in a definition (`x-cms.link` of a consent field):
 * only http(s), mailto and paths on the site, so no renderer (the site, the
 * admin preview, another frontend) ever gets a `javascript:` or `data:` URL.
 */

/** The href if it is safe to render as a link (`https:`, `http:`, `mailto:`, or `/path` on the site), else null. */
export function safeLinkHref(href: unknown): string | null {
  if (typeof href !== 'string') return null;
  const value = href.trim();
  if (!value || value.length > 2000 || /[\u0000-\u001f\u007f\\]/.test(value)) return null;
  if (/^\/(?!\/)/.test(value)) return value;
  try {
    const url = new URL(value);
    return ['https:', 'http:', 'mailto:'].includes(url.protocol) ? value : null;
  } catch {
    return null;
  }
}
