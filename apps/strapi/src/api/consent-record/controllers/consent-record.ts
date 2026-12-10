/**
 * POST /api/consent: one proof of consent (src/utils/consent-log.ts).
 *
 * 1. 404 unless CONSENT_LOG=true.
 * 2. In-memory limit per IP (this replica): 429 with Retry-After.
 * 3. Body checked: 400 when it is not a consent record.
 * 4. Stored, with the IP's keyed hash only when CONSENT_LOG_IP=hash.
 * 5. At most once an hour per replica, records past retention are deleted.
 */
import { errors } from '@strapi/utils';

import { createAttemptLimiter, hashIp, type Limit } from '../../../utils/contact';
import { parseConsentRecord, retentionCutoff, type ConsentLogConfig } from '../../../utils/consent-log';

const UID = 'api::consent-record.consent-record';
const PURGE_EVERY_MS = 60 * 60 * 1000;

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Ctx = any;

let limiter: ReturnType<typeof createAttemptLimiter> | undefined;
let limiterLimit: Limit | undefined;
let lastPurge = 0;

async function purgeExpired(settings: ConsentLogConfig) {
  const cutoff = retentionCutoff(settings.retentionDays);
  if (!cutoff || Date.now() - lastPurge < PURGE_EVERY_MS) return;
  lastPurge = Date.now();
  try {
    const { count } = (await strapi.db.query(UID).deleteMany({ where: { createdAt: { $lt: cutoff } } })) as { count: number };
    if (count) strapi.log.info(`[consent] ${count} record(s) past retention deleted`);
  } catch (error) {
    strapi.log.error(`[consent] retention purge failed: ${(error as Error).message}`);
  }
}

export default {
  async record(ctx: Ctx) {
    const settings = strapi.config.get('consent') as ConsentLogConfig;
    if (!settings.enabled) throw new errors.NotFoundError('Not Found');

    const ip: string | undefined = ctx.request.ip;
    const key = hashIp(ip, settings.ipSalt || 'consent');
    if (!limiter || limiterLimit !== settings.rateLimit) {
      limiter = createAttemptLimiter(settings.rateLimit);
      limiterLimit = settings.rateLimit;
    }
    const wait = limiter.hit(key);
    if (wait > 0) {
      ctx.set('Retry-After', String(wait));
      throw new errors.RateLimitError('Too many requests', { retryAfter: wait });
    }

    const input = parseConsentRecord(ctx.request.body);
    if (!input) throw new errors.ValidationError('Invalid consent record');

    await strapi.db.query(UID).create({
      data: { ...input, ipHash: settings.hashIp && settings.ipSalt ? key : null },
    });
    void purgeExpired(settings);

    ctx.status = 200;
    ctx.body = { data: { ok: true } };
  },
};
