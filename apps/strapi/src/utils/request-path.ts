/**
 * A request path as the router matches it, for middlewares that act on some
 * routes only (body limits): percent-decoded, lower-cased, repeated slashes
 * collapsed and no trailing slash. `/API//Contact/` and `/api/%63ontact` are
 * `/api/contact`, so a limit cannot be stepped around by spelling the path
 * differently.
 */
export function normalizePath(path: string): string {
  let decoded = path;
  try {
    decoded = decodeURIComponent(path);
  } catch {
    // Malformed escapes: the router will not match it either.
  }
  return decoded.toLowerCase().replace(/\/{2,}/g, '/').replace(/\/+$/, '') || '/';
}
