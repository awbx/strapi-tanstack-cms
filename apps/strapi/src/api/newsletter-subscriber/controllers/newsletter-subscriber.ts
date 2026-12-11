/**
 * The newsletter's public routes (routes/newsletter.ts). Logs carry document
 * ids and outcomes only, never addresses.
 *
 * POST /api/newsletter/subscribe, in order:
 * 1. in-memory attempt limit per IP (every request, this replica);
 * 2. body validated with the shared schema: 400 with `details.errors`;
 * 3. Cloudflare Turnstile, when TURNSTILE_SECRET_KEY is set;
 * 4. sign-ups per IP (database, every replica): 429 with Retry-After;
 * 5. honeypot and fill time: dropped (nothing stored, nobody emailed);
 * 6. the service creates or refreshes the record and sends the confirmation
 *    after the answer (at most one per address per cooldown; none to a
 *    bounced address; an opt-out holds until the new link is confirmed).
 * Steps 5 and 6 answer the same 200 and message whatever the address, so the
 * form cannot tell who is subscribed.
 */
import { errors } from '@strapi/utils';
import {
  NEWSLETTER_SUBSCRIBE_MESSAGE,
  newsletterSubscribeRequestSchema,
  newsletterTokenSchema,
  newsletterUnsubscribeRequestSchema,
} from '@cms/strapi-schemas/newsletter';

import { createAttemptLimiter, hashIp, retryAfterSeconds, validationErrors, type Limit } from '../../../utils/contact';
import type { NewsletterConfig } from '../../../utils/newsletter/config';
import { sameSecret } from '../../../utils/newsletter/tokens';
import { NewsletterTokenError } from '../services/newsletter-subscriber';

const UID = 'api::newsletter-subscriber.newsletter-subscriber';
/** Providers whose webhook settings take a URL only (no header): their secret may come as `?secret=`. */
const URL_SECRET_PROVIDERS = new Set(['mailchimp', 'listmonk', 'resend']);
const TURNSTILE_VERIFY_URL = 'https://challenges.cloudflare.com/turnstile/v0/siteverify';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Ctx = any;

const config = (): NewsletterConfig => strapi.config.get('newsletter') as NewsletterConfig;
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const service = (): any => strapi.service(UID);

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
  strapi.log.info(`[newsletter] rate limited (${scope}), retry after ${seconds}s`);
  return new errors.RateLimitError(`Too many sign-ups. Please try again in ${minutes} minute${minutes === 1 ? '' : 's'}.`, {
    retryAfter: seconds,
  });
}

async function verifyTurnstile(secret: string, token: string | undefined, ip: string | undefined): Promise<boolean> {
  if (!token) return false;
  try {
    const body = new URLSearchParams({ secret, response: token, ...(ip ? { remoteip: ip } : {}) });
    const response = await fetch(TURNSTILE_VERIFY_URL, { method: 'POST', body, signal: AbortSignal.timeout(5000) });
    return ((await response.json()) as { success?: boolean }).success === true;
  } catch (error) {
    strapi.log.warn(`[newsletter] Turnstile verification failed: ${(error as Error).message}`);
    return false;
  }
}

function tokenError(error: unknown): never {
  if (error instanceof NewsletterTokenError) {
    throw new errors.ValidationError(error.message, { reason: error.reason });
  }
  throw error;
}

function parseToken(raw: unknown): string {
  const parsed = newsletterTokenSchema.safeParse(raw);
  if (!parsed.success) throw new errors.ValidationError('This link is not valid', { reason: 'invalid' });
  return parsed.data;
}

const wantsHtml = (ctx: Ctx) => {
  const accept = String(ctx.get('accept') ?? '');
  return accept.includes('text/html') && !accept.includes('application/json');
};

export default {
  async subscribe(ctx: Ctx) {
    const settings = config();
    const ip: string | undefined = ctx.request.ip;
    const ipHash = hashIp(ip, settings.ipSalt);

    const waitAttempts = attemptLimiter(settings.rateLimit.attempts).hit(ipHash);
    if (waitAttempts > 0) throw tooMany(ctx, waitAttempts, 'attempts');

    const parsed = newsletterSubscribeRequestSchema.safeParse(ctx.request.body ?? {});
    if (!parsed.success) {
      throw new errors.ValidationError('Please check the form', { errors: validationErrors(parsed.error.issues) });
    }
    const input = parsed.data;

    if (settings.turnstileSecret && !(await verifyTurnstile(settings.turnstileSecret, input.turnstileToken, ip))) {
      throw new errors.ValidationError('Please check the form', {
        errors: [{ path: ['turnstileToken'], message: 'We could not verify that you are not a robot. Please try again.', name: 'ValidationError' }],
      });
    }

    const limit = settings.rateLimit.ip;
    if (limit.max > 0) {
      const since = new Date(Date.now() - limit.window * 1000);
      const recent = (await strapi.db.query(UID).findMany({
        select: ['requestedAt'],
        where: { ipHash, requestedAt: { $gt: since } },
        orderBy: { requestedAt: 'desc' },
        limit: limit.max,
      })) as Array<{ requestedAt: string | Date }>;
      const wait = retryAfterSeconds(recent.map((row) => new Date(row.requestedAt)), limit);
      if (wait > 0) throw tooMany(ctx, wait, 'ip');
    }

    const bot =
      (input.website && input.website.trim() !== '') ||
      (settings.minFillMs > 0 && (input.elapsedMs === undefined || input.elapsedMs < settings.minFillMs));
    if (bot) {
      strapi.log.info('[newsletter] sign-up dropped as spam');
    } else {
      const outcome = await service().subscribe({ ...input, ipHash }, input.source ?? 'section');
      strapi.log.info(`[newsletter] sign-up: ${outcome}`);
    }

    ctx.status = 200;
    ctx.body = { data: { ok: true, message: NEWSLETTER_SUBSCRIBE_MESSAGE } };
  },

  /** POST `{ token }`: the confirm page's button, never the link itself. */
  async confirm(ctx: Ctx) {
    const token = parseToken((ctx.request.body ?? {}).token);
    await service().confirm(token).catch(tokenError);
    ctx.body = { data: { status: 'subscribed' } };
  },

  /**
   * GET: checks the link and changes nothing (mail scanners open links). A
   * browser (Accept: text/html) is sent to the site's page with the button.
   */
  async checkUnsubscribe(ctx: Ctx) {
    const token = parseToken(ctx.query.token);
    const subscriber = await service().checkUnsubscribe(token).catch(tokenError);
    if (wantsHtml(ctx)) {
      ctx.status = 303;
      ctx.redirect(`${config().clientUrl}/newsletter/unsubscribe?token=${encodeURIComponent(token)}`);
      return;
    }
    // Public answer: `status`, as before the attribute became `subscriptionStatus`.
    ctx.body = { data: { valid: true, status: subscriber.subscriptionStatus } };
  },

  /** POST: `{ token }` (the site's button) or `?token=` with `List-Unsubscribe=One-Click` (RFC 8058). */
  async unsubscribe(ctx: Ctx) {
    const body = newsletterUnsubscribeRequestSchema.safeParse(ctx.request.body ?? {});
    if (!body.success) throw new errors.ValidationError('This link is not valid', { reason: 'invalid' });
    const token = parseToken(body.data.token ?? ctx.query.token);
    await service().unsubscribe(token).catch(tokenError);
    ctx.body = { data: { status: 'unsubscribed' } };
  },

  /**
   * POST /api/newsletter/webhooks/:provider: the provider's unsubscribes and
   * bounces. The shared secret (NEWSLETTER_WEBHOOK_SECRET) comes as
   * `X-Webhook-Secret` or `Authorization: Bearer`; as `?secret=` only from
   * providers whose webhooks cannot carry a header (URL_SECRET_PROVIDERS),
   * as URLs end up in logs. Mailchimp checks the URL with a GET first: 200
   * with the right secret.
   */
  async webhook(ctx: Ctx) {
    const settings = config();
    const inUrl = URL_SECRET_PROVIDERS.has(ctx.params.provider) && typeof ctx.query.secret === 'string' ? ctx.query.secret : '';
    const given = ctx.get('x-webhook-secret') || String(ctx.get('authorization') ?? '').replace(/^Bearer\s+/i, '') || inUrl;
    if (!settings.webhookSecret || !sameSecret(given || undefined, settings.webhookSecret)) {
      throw new errors.UnauthorizedError('Invalid webhook secret');
    }
    const adapter = service().provider();
    if (!adapter || adapter.name !== ctx.params.provider) throw new errors.NotFoundError('Unknown provider');
    if (ctx.method === 'GET') {
      ctx.body = { data: { ok: true } };
      return;
    }
    const events = adapter.parseWebhook(ctx.request.body ?? {});
    const applied = await service().applyProviderEvents(events);
    ctx.body = { data: { received: events.length, applied } };
  },
};
