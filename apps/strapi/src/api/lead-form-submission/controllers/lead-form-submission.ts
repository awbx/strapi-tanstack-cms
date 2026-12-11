/**
 * POST /api/lead-form-submissions: an email left with a lead form. The
 * contact form's rules (config/contact.ts, README "Contact form"):
 *
 * 1. in-memory attempt limit per IP (every request, this replica);
 * 2. body validated with the shared strict schema (@cms/strapi-schemas/contact):
 *    400 with `details.errors`; the inbox status is never the visitor's;
 * 3. Cloudflare Turnstile, when TURNSTILE_SECRET_KEY is set;
 * 4. stored leads per IP and per email (database, every replica): 429 with
 *    Retry-After;
 * 5. honeypot and fill time: dropped (nothing stored), answered the same.
 *
 * Logs carry the document id and outcome only, never the address.
 */
import { errors } from '@strapi/utils';
import { leadFormRequestSchema } from '@cms/strapi-schemas/contact';

import {
  createAttemptLimiter,
  hashIp,
  retryAfterSeconds,
  validationErrors,
  verifyTurnstile,
  type ContactConfig,
  type Limit,
} from '../../../utils/contact';

const UID = 'api::lead-form-submission.lead-form-submission';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Ctx = any;

const config = (): ContactConfig => strapi.config.get('contact') as ContactConfig;

let attempts: ReturnType<typeof createAttemptLimiter> | undefined;
let attemptsLimit: Limit | undefined;
function attemptLimiter(limit: Limit) {
  if (!attempts || attemptsLimit !== limit) {
    attempts = createAttemptLimiter(limit);
    attemptsLimit = limit;
  }
  return attempts;
}

function tooMany(ctx: Ctx, seconds: number, scope: string) {
  ctx.set('Retry-After', String(seconds));
  const minutes = Math.max(1, Math.ceil(seconds / 60));
  strapi.log.info(`[lead-form] rate limited (${scope}), retry after ${seconds}s`);
  return new errors.RateLimitError(`Too many requests. Please try again in ${minutes} minute${minutes === 1 ? '' : 's'}.`, { retryAfter: seconds });
}

async function windowWait(where: Record<string, unknown>, limit: Limit): Promise<number> {
  if (limit.max === 0) return 0;
  const since = new Date(Date.now() - limit.window * 1000);
  const rows = (await strapi.db.query(UID).findMany({
    select: ['createdAt'],
    where: { ...where, createdAt: { $gt: since } },
    orderBy: { createdAt: 'desc' },
    limit: limit.max,
  })) as Array<{ createdAt: string | Date }>;
  return retryAfterSeconds(rows.map((row) => new Date(row.createdAt)), limit);
}

export default {
  async submit(ctx: Ctx) {
    const settings = config();
    const ip: string | undefined = ctx.request.ip;
    const ipHash = hashIp(ip, settings.ipSalt);

    const waitAttempts = attemptLimiter(settings.rateLimit.attempts).hit(ipHash);
    if (waitAttempts > 0) throw tooMany(ctx, waitAttempts, 'attempts');

    const parsed = leadFormRequestSchema.safeParse(ctx.request.body ?? {});
    if (!parsed.success) {
      throw new errors.ValidationError('Please check the form', { errors: validationErrors(parsed.error.issues) });
    }
    const input = parsed.data;

    if (settings.turnstileSecret && !(await verifyTurnstile(settings.turnstileSecret, input.turnstileToken, ip, (message) => strapi.log.warn(`[lead-form] ${message}`)))) {
      throw new errors.ValidationError('Please check the form', {
        errors: [{ path: ['turnstileToken'], message: 'We could not verify that you are not a robot. Please try again.', name: 'ValidationError' }],
      });
    }

    const email = input.email.toLowerCase();
    const waitIp = await windowWait({ ipHash }, settings.rateLimit.ip);
    if (waitIp > 0) throw tooMany(ctx, waitIp, 'ip');
    const waitEmail = await windowWait({ email }, settings.rateLimit.email);
    if (waitEmail > 0) throw tooMany(ctx, waitEmail, 'email');

    const bot = (input.website && input.website.trim() !== '') || (settings.minFillMs > 0 && (input.elapsedMs === undefined || input.elapsedMs < settings.minFillMs));
    if (bot) {
      strapi.log.info('[lead-form] submission dropped as spam');
    } else {
      const created = await strapi.documents(UID).create({ data: { email, location: input.location || null, ipHash } });
      strapi.log.info(`[lead-form] submission ${created.documentId} stored`);
    }

    ctx.status = 200;
    ctx.body = { data: { ok: true } };
  },
};
