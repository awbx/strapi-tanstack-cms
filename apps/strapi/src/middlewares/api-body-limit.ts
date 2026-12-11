/**
 * global::api-body-limit (config/middlewares.ts, before strapi::body): the
 * Content API's (`/api/*`) JSON and form bodies are refused on their declared
 * length above `maxBytes` (API_MAX_BODY_KB, 256 KB by default), before they
 * are parsed. The admin keeps strapi::body's own limit (1 MB: the form
 * builder's definitions), multipart uploads formidable's, and the routes with
 * a limit of their own (contact, newsletter, lead form, forms) theirs. A body
 * without a Content-Length is still capped by strapi::body.
 */
import { normalizePath } from '../utils/request-path';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Ctx = any;

const WITH_BODY = new Set(['POST', 'PUT', 'PATCH']);

export default ({ maxBytes = 256 * 1024 }: { maxBytes?: number } = {}) =>
  async (ctx: Ctx, next: () => Promise<void>) => {
    if (!WITH_BODY.has(ctx.method)) return next();
    const path = normalizePath(ctx.path);
    if (!path.startsWith('/api/') || path.startsWith('/api/forms/')) return next();
    if (String(ctx.get('content-type')).toLowerCase().startsWith('multipart/')) return next();
    const declared = ctx.get('content-length');
    if (declared !== '' && (!/^\d+$/.test(declared) || Number(declared) > maxBytes)) {
      ctx.status = 413;
      ctx.body = {
        data: null,
        error: { status: 413, name: 'PayloadTooLargeError', message: `The request must be at most ${Math.floor(maxBytes / 1024)} KB`, details: {} },
      };
      return;
    }
    return next();
  };
