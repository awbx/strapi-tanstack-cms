/**
 * Webhooks: one `webhook-delivery` row per enabled webhook and submission
 * (the queue and the delivery log, like the newsletter's sync queue).
 *
 * - Sent right after the submission, then by a cron job every minute
 *   (`server.cron.enabled`): due rows (`pending`, `nextAt` passed).
 * - Once across replicas: a row is claimed with one conditional UPDATE
 *   (`claimedAt` empty or stale) before it is sent.
 * - POST JSON, `X-CMS-Signature: t=<unix>,v1=<HMAC-SHA256(secret, "<t>.<body>")>`,
 *   `X-CMS-Event`, `X-CMS-Delivery` (the row's id: receivers deduplicate).
 * - Only to public addresses (../net.ts): the host is resolved once, every
 *   address checked (no loopback, private, link-local, CGNAT or metadata
 *   address), and the connection made to those; the log keeps a generic
 *   error, never internal details. FORMS_WEBHOOK_ALLOW_PRIVATE / development
 *   lift it.
 * - A 2xx answer delivers it; anything else is retried with exponential
 *   backoff (30 s, 1 min, 2 min … 1 h), at most 8 attempts, then `failed`
 *   (the admin can retry it).
 */
import { DELIVERY_UID } from '../../shared/constants';
import { deliveryError, postWebhook } from '../net';
import { signWebhook, webhookBackoff, type FormRow } from '../rules';
import { settings, type Strapi } from '../utils';
import type { StoredSubmission } from './notifications';

export const WEBHOOK_EVENT = 'submission.created';
/** A claim older than this is taken over (the replica that held it died mid-send). */
const STALE_CLAIM_MS = 5 * 60_000;
const BATCH = 20;

export function webhookPayload(form: Pick<FormRow, 'id' | 'documentId' | 'slug' | 'name' | 'version'>, submission: StoredSubmission & { language?: string | null }) {
  return {
    event: WEBHOOK_EVENT,
    form: { documentId: form.documentId, slug: form.slug, name: form.name, version: form.version },
    submission: {
      id: submission.documentId,
      createdAt: new Date(submission.createdAt).toISOString(),
      locale: submission.language ?? null,
      sourcePage: submission.sourcePage,
      answers: submission.answers,
      // Names and types only: the bytes are read in the admin.
      files: submission.files.map((file) => ({ ref: file.ref, field: file.field, name: file.name, type: file.mime, size: file.size })),
    },
  };
}

export default ({ strapi }: { strapi: Strapi }) => {
  const deliveries = () => strapi.db.query(DELIVERY_UID);
  let running: Promise<number> | null = null;

  async function claim(id: number, now: Date): Promise<boolean> {
    const { count } = await deliveries().updateMany({
      where: { id, deliveryStatus: 'pending', $or: [{ claimedAt: { $null: true } }, { claimedAt: { $lt: new Date(now.getTime() - STALE_CLAIM_MS) } }] },
      data: { claimedAt: now },
    });
    return count === 1;
  }

  async function deliver(row: { id: number; url: string; event: string; payload: unknown; attempts: number; webhookId: string; form?: FormRow | null }) {
    const config = settings().webhooks;
    const hook = (row.form?.webhooks ?? []).find((candidate) => candidate.id === row.webhookId);
    const attempts = row.attempts + 1;
    if (!hook || hook.enabled === false) {
      await deliveries().update({ where: { id: row.id }, data: { deliveryStatus: 'failed', attempts, lastError: 'The webhook was removed or disabled', claimedAt: null } });
      return;
    }
    const body = JSON.stringify({ ...(row.payload as object), deliveryId: row.id });
    let status = 0;
    let error: string | null = null;
    try {
      status = await postWebhook(
        hook.url,
        {
          'content-type': 'application/json',
          'user-agent': 'cms-forms-webhook/1',
          'x-cms-event': row.event,
          'x-cms-delivery': String(row.id),
          'x-cms-signature': signWebhook(hook.secret, body),
        },
        body,
        { timeoutMs: config.timeoutMs, allowPrivate: config.allowPrivate },
      );
      if (status < 200 || status >= 300) error = `HTTP ${status}`;
    } catch (failure) {
      error = deliveryError(failure);
    }
    if (!error) {
      await deliveries().update({ where: { id: row.id }, data: { deliveryStatus: 'delivered', attempts, lastStatus: status, lastError: null, deliveredAt: new Date(), nextAt: null, claimedAt: null } });
      return;
    }
    const failed = attempts >= config.maxAttempts;
    await deliveries().update({
      where: { id: row.id },
      data: {
        deliveryStatus: failed ? 'failed' : 'pending',
        attempts,
        lastStatus: status,
        lastError: error,
        nextAt: failed ? null : new Date(Date.now() + webhookBackoff(attempts) * 1000),
        claimedAt: null,
      },
    });
    strapi.log.warn(`[forms] webhook delivery ${row.id} attempt ${attempts} failed (${error})${failed ? ': given up' : ''}`);
  }

  async function processDue(now = new Date()): Promise<number> {
    let sent = 0;
    for (;;) {
      const due = await deliveries().findMany({
        where: { deliveryStatus: 'pending', $or: [{ nextAt: { $null: true } }, { nextAt: { $lte: now } }] },
        orderBy: { id: 'asc' },
        limit: BATCH,
        populate: { form: { select: ['id', 'webhooks'] } },
      });
      if (!due.length) return sent;
      let claimed = 0;
      for (const row of due) {
        if (!(await claim(row.id, now))) continue;
        claimed += 1;
        await deliver(row);
        sent += 1;
      }
      if (claimed === 0 || due.length < BATCH) return sent;
    }
  }

  return {
    /** Queues one delivery per enabled webhook; sends them now (not waited for). */
    async enqueue(form: FormRow, submission: StoredSubmission & { language?: string | null }) {
      const hooks = (form.webhooks ?? []).filter((hook) => hook.enabled !== false);
      if (!hooks.length) return 0;
      const payload = webhookPayload(form, submission);
      for (const hook of hooks) {
        await deliveries().create({
          data: { form: form.id, submission: submission.id, webhookId: hook.id, url: hook.url, event: WEBHOOK_EVENT, payload, deliveryStatus: 'pending', attempts: 0, nextAt: new Date() },
        });
      }
      void this.run();
      return hooks.length;
    },

    /** Sends what is due; one run at a time per process. */
    run(): Promise<number> {
      running ??= processDue()
        .catch((error: Error) => {
          strapi.log.error(`[forms] webhook queue failed: ${error.message}`);
          return 0;
        })
        .finally(() => {
          running = null;
        });
      return running;
    },

    async list(formId: number, page = 1, pageSize = 50) {
      const where = { form: { id: formId } };
      const [rows, total] = await Promise.all([
        deliveries().findMany({
          where,
          select: ['id', 'webhookId', 'url', 'event', 'deliveryStatus', 'attempts', 'nextAt', 'lastStatus', 'lastError', 'deliveredAt', 'createdAt'],
          populate: { submission: { select: ['documentId'] } },
          orderBy: { id: 'desc' },
          offset: (page - 1) * pageSize,
          limit: pageSize,
        }),
        deliveries().count({ where }),
      ]);
      return { data: rows, meta: { pagination: { page, pageSize, total, pageCount: Math.ceil(total / pageSize) } } };
    },

    /** A failed (or pending) delivery is tried again now. */
    async retry(formId: number, id: number) {
      const row = await deliveries().findOne({ where: { id, form: { id: formId } }, select: ['id', 'deliveryStatus'] });
      if (!row || row.deliveryStatus === 'delivered') return null;
      await deliveries().update({ where: { id }, data: { deliveryStatus: 'pending', nextAt: new Date(), claimedAt: null, attempts: 0 } });
      await this.run();
      return deliveries().findOne({ where: { id }, select: ['id', 'deliveryStatus', 'attempts', 'lastStatus', 'lastError', 'deliveredAt'] });
    },
  };
};
