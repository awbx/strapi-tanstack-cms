/**
 * global::contact-body-limit (config/middlewares.ts, before strapi::body):
 * POST /api/contact (and the newsletter's subscribe, the lead form) takes at most `maxBodyBytes` (16 KB by default) of
 * declared length, instead of the 1 MB every other JSON route may parse.
 * Without a Content-Length (chunked) the request is refused: browsers and
 * fetch always send one for a JSON body. The path is compared as the router matches
 * it (normalizePath: /api/Contact/ is /api/contact).
 */
import type { ContactConfig } from '../utils/contact';
import { normalizePath } from '../utils/request-path';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Ctx = any;

/** The public forms' POSTs (not the RFC 8058 one-click unsubscribe: mail servers may send it chunked). */
const LIMITED = new Set(['/api/contact', '/api/newsletter/subscribe', '/api/lead-form-submissions']);

const error = (status: number, name: string, message: string) => ({ data: null, error: { status, name, message, details: {} } });

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export default (_config: unknown, { strapi }: { strapi: any }) =>
  async (ctx: Ctx, next: () => Promise<void>) => {
    if (ctx.method !== 'POST' || !LIMITED.has(normalizePath(ctx.path))) return next();
    const { maxBodyBytes } = strapi.config.get('contact') as ContactConfig;
    const declared = ctx.get('content-length');
    if (declared === '') {
      ctx.status = 411;
      ctx.body = error(411, 'LengthRequiredError', 'Content-Length is required');
      return;
    }
    if (!/^\d+$/.test(declared) || Number(declared) > maxBodyBytes) {
      ctx.status = 413;
      ctx.body = error(413, 'PayloadTooLargeError', `The message must be at most ${Math.floor(maxBodyBytes / 1024)} KB`);
      return;
    }
    return next();
  };
