/**
 * global::forms-body-limit (config/middlewares.ts, before strapi::body): the
 * form builder's public POSTs (src/plugins/forms) are refused on their
 * declared length, before anything is parsed or written to disk:
 *
 * - `/api/forms/:slug/submissions` and `/start`: JSON, at most
 *   `maxBodyBytes` (FORMS_MAX_BODY_KB, 256 KB by default);
 * - `/api/forms/:slug/files`: one file, at most `maxFileBytes`
 *   (FORMS_MAX_FILE_MB) plus 64 KB for the multipart envelope.
 *
 * Without a Content-Length (chunked) the request is refused: browsers and
 * fetch always send one. Does nothing when the forms plugin is off. The path is
 * matched as the router matches it (normalizePath: /api/FORMS/x/Submissions/).
 */
import { normalizePath } from '../utils/request-path';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Ctx = any;

const ROUTE = /^\/api\/forms\/[^/]+\/(submissions|start|files)$/;
const ENVELOPE = 64 * 1024;

const error = (status: number, name: string, message: string) => ({ data: null, error: { status, name, message, details: {} } });

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export default (_config: unknown, { strapi }: { strapi: any }) =>
  async (ctx: Ctx, next: () => Promise<void>) => {
    if (ctx.method !== 'POST') return next();
    const match = ROUTE.exec(normalizePath(ctx.path));
    if (!match) return next();
    const settings = strapi.config.get('plugin::forms') as { maxBodyBytes?: number; maxFileBytes?: number } | undefined;
    if (!settings?.maxFileBytes) return next();
    const limit = match[1] === 'files' ? settings.maxFileBytes + ENVELOPE : (settings.maxBodyBytes ?? 256 * 1024);
    const declared = ctx.get('content-length');
    if (declared === '') {
      ctx.status = 411;
      ctx.body = error(411, 'LengthRequiredError', 'Content-Length is required');
      return;
    }
    if (!/^\d+$/.test(declared) || Number(declared) > limit) {
      ctx.status = 413;
      ctx.body = error(413, 'PayloadTooLargeError', `The request must be at most ${Math.floor(limit / 1024)} KB`);
      return;
    }
    return next();
  };
