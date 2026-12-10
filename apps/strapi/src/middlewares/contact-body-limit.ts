/**
 * global::contact-body-limit (config/middlewares.ts, before strapi::body):
 * POST /api/contact takes at most `maxBodyBytes` (16 KB by default) of
 * declared length, instead of the 1 MB every other JSON route may parse.
 * Without a Content-Length (chunked) the request is refused: browsers and
 * fetch always send one for a JSON body.
 */
import type { ContactConfig } from '../utils/contact';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Ctx = any;

const error = (status: number, name: string, message: string) => ({ data: null, error: { status, name, message, details: {} } });

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export default (_config: unknown, { strapi }: { strapi: any }) =>
  async (ctx: Ctx, next: () => Promise<void>) => {
    if (ctx.method !== 'POST' || ctx.path.replace(/\/+$/, '') !== '/api/contact') return next();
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
