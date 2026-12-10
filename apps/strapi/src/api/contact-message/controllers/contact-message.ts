/**
 * POST /api/contact: the site's contact form.
 *
 * 1. In-memory attempt limit per IP (every request, this replica).
 * 2. Body validated with the shared zod schema (@cms/strapi-schemas/contact):
 *    400 with Strapi's `details.errors`.
 * 3. Cloudflare Turnstile, when TURNSTILE_SECRET_KEY is set.
 * 4. Rate limits per IP and per sender email, counted on the stored messages
 *    (sliding window, shared by every replica): 429 with Retry-After.
 * 5. Spam signals (honeypot, fill time, links): stored as `spam`, not
 *    emailed, answered like any other message.
 * 6. Stored first, then the team is emailed: a failed email loses nothing.
 *
 * Logs carry the document id and outcome only: no names, emails or messages.
 */
import { errors } from '@strapi/utils';
import { contactRequestSchema, type ContactRequest } from '@cms/strapi-schemas/contact';

import {
  acknowledgementEmail,
  createAttemptLimiter,
  hashIp,
  notificationEmail,
  retryAfterSeconds,
  spamReason,
  validationErrors,
  type ContactConfig,
  type Limit,
  type StoredMessage,
} from '../../../utils/contact';

const UID = 'api::contact-message.contact-message';
const TURNSTILE_VERIFY_URL = 'https://challenges.cloudflare.com/turnstile/v0/siteverify';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Ctx = any;

const config = (): ContactConfig => strapi.config.get('contact') as ContactConfig;

let attempts: ReturnType<typeof createAttemptLimiter> | undefined;
let attemptsLimit: Limit | undefined;
/** The per-replica limiter, rebuilt if the configuration object changes (tests). */
function attemptLimiter(limit: Limit) {
  if (!attempts || attemptsLimit !== limit) {
    attempts = createAttemptLimiter(limit);
    attemptsLimit = limit;
  }
  return attempts;
}

function tooMany(ctx: Ctx, seconds: number, scope: 'ip' | 'email' | 'attempts') {
  ctx.set('Retry-After', String(seconds));
  const minutes = Math.max(1, Math.ceil(seconds / 60));
  strapi.log.info(`[contact] rate limited (${scope}), retry after ${seconds}s`);
  return new errors.RateLimitError(
    `Too many messages. Please try again in ${minutes} minute${minutes === 1 ? '' : 's'}.`,
    { retryAfter: seconds },
  );
}

/** Seconds until `where` has fewer than `limit.max` messages in the window, 0 if it already has. */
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

async function verifyTurnstile(secret: string, token: string | undefined, ip: string | undefined): Promise<boolean> {
  if (!token) return false;
  try {
    const body = new URLSearchParams({ secret, response: token, ...(ip ? { remoteip: ip } : {}) });
    const response = await fetch(TURNSTILE_VERIFY_URL, { method: 'POST', body, signal: AbortSignal.timeout(5000) });
    const result = (await response.json()) as { success?: boolean };
    return result.success === true;
  } catch (error) {
    strapi.log.warn(`[contact] Turnstile verification failed: ${(error as Error).message}`);
    return false;
  }
}

/** The team's email, then the optional acknowledgement. Errors are logged, never thrown. */
async function sendEmails(message: StoredMessage, settings: ContactConfig) {
  const email = strapi.plugin('email').service('email');
  if (settings.toEmail.length > 0) {
    try {
      await email.send({ to: settings.toEmail.join(', '), replyTo: message.email, ...notificationEmail(message, settings.publicUrl) });
    } catch (error) {
      strapi.log.error(`[contact] notification email for message ${message.documentId} failed: ${(error as Error).message}`);
    }
  }
  if (settings.sendAck) {
    try {
      await email.send({ to: message.email, ...acknowledgementEmail() });
    } catch (error) {
      strapi.log.error(`[contact] acknowledgement email for message ${message.documentId} failed: ${(error as Error).message}`);
    }
  }
}

export default {
  async submit(ctx: Ctx) {
    const settings = config();
    const ip: string | undefined = ctx.request.ip;
    const ipHash = hashIp(ip, settings.ipSalt);

    const waitAttempts = attemptLimiter(settings.rateLimit.attempts).hit(ipHash);
    if (waitAttempts > 0) throw tooMany(ctx, waitAttempts, 'attempts');

    const parsed = contactRequestSchema.safeParse(ctx.request.body ?? {});
    if (!parsed.success) {
      throw new errors.ValidationError('Please check the form', { errors: validationErrors(parsed.error.issues) });
    }
    const input: ContactRequest = parsed.data;

    if (settings.turnstileSecret && !(await verifyTurnstile(settings.turnstileSecret, input.turnstileToken, ip))) {
      throw new errors.ValidationError('Please check the form', {
        errors: [{ path: ['turnstileToken'], message: 'We could not verify that you are not a robot. Please try again.', name: 'ValidationError' }],
      });
    }

    const email = input.email.toLowerCase();
    const waitIp = await windowWait({ ipHash }, settings.rateLimit.ip);
    if (waitIp > 0) throw tooMany(ctx, waitIp, 'ip');
    const waitEmail = await windowWait({ email }, settings.rateLimit.email);
    if (waitEmail > 0) throw tooMany(ctx, waitEmail, 'email');

    const reason = spamReason(input, settings);
    const userAgent = String(ctx.request.get('user-agent') ?? '').slice(0, 300) || null;
    const created = (await strapi.documents(UID).create({
      data: {
        name: input.name,
        email,
        company: input.company || null,
        subject: input.subject || null,
        message: input.message,
        consent: input.consent,
        status: reason ? 'spam' : 'new',
        spamReason: reason,
        pagePath: input.pagePath ?? null,
        pageLocale: input.pageLocale ?? null,
        ipHash,
        userAgent,
      },
    })) as unknown as StoredMessage;
    strapi.log.info(`[contact] message ${created.documentId} stored${reason ? ` as spam (${reason})` : ''}`);

    // After the answer: SMTP can be slow, and the message is already safe.
    if (!reason) void sendEmails(created, settings);

    ctx.status = 200;
    ctx.body = { data: { ok: true } };
  },
};
