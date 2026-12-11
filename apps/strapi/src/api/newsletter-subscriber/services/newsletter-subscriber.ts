/**
 * The newsletter's rules, used by the public routes (controllers), the
 * profile switch (auth-extras' PUT /auth/profile), the admin (CSV export,
 * delete) and the cron (provider sync queue, purge).
 *
 * Statuses: `pending` (signed up, not confirmed) -> `subscribed` (confirmed)
 * -> `unsubscribed` (a link, the profile, the provider) or `bounced` (the
 * provider). An opt-out is kept: a sign-up again from `unsubscribed` sends a
 * new confirmation but the record stays `unsubscribed` (with its
 * `unsubscribedAt`) until that link is confirmed; a `bounced` address gets
 * nothing. The purge of unconfirmed sign-ups never deletes a past opt-out.
 *
 * Provider sync is a queue on the records themselves (`syncPending`,
 * `syncAttempts`, `nextSyncAt`): a confirm or unsubscribe queues the record
 * and tries it at once; the cron retries failures with exponential backoff,
 * keeping the last error in `syncError`.
 */
import { factories } from '@strapi/strapi';
import { NEWSLETTER_FEATURES } from '@cms/shared';
import type { NewsletterSource, NewsletterStatus, NewsletterSubscribeRequest } from '@cms/strapi-schemas/newsletter';

import type { NewsletterConfig } from '../../../utils/newsletter/config';
import { errorText } from '../../../utils/redact';
import { confirmationEmail, newsletterLinks, welcomeEmail } from '../../../utils/newsletter/emails';
import {
  backoffSeconds,
  createProvider,
  ProviderError,
  type NewsletterProvider,
  type WebhookEvent,
} from '../../../utils/newsletter/providers';
import {
  confirmExpiry,
  confirmToken,
  unsubscribeToken,
  verifyConfirmToken,
  verifyUnsubscribeToken,
  type TokenError,
} from '../../../utils/newsletter/tokens';

const UID = 'api::newsletter-subscriber.newsletter-subscriber';
const USER_UID = 'plugin::users-permissions.user';

export interface Subscriber {
  id: number;
  documentId: string;
  email: string;
  subscriptionStatus: NewsletterStatus;
  source: NewsletterSource;
  preferredLocale?: string | null;
  requestedAt?: string | Date | null;
  confirmedAt?: string | Date | null;
  unsubscribedAt?: string | Date | null;
  consentText?: string | null;
  consentVersion?: string | null;
  providerId?: string | null;
  lastSyncedAt?: string | Date | null;
  syncError?: string | null;
  syncPending?: boolean | null;
  syncAttempts?: number | null;
  nextSyncAt?: string | Date | null;
}

/** A bad or expired link: the controllers answer 400 with `details.reason`. */
export class NewsletterTokenError extends Error {
  constructor(readonly reason: TokenError) {
    super(reason === 'expired' ? 'This link has expired' : 'This link is not valid');
  }
}

/** Addresses no mail reaches: phone sign-ups' placeholders (`…@phone.invalid`). */
const undeliverable = (email: string | null | undefined) => !email || /\.invalid$/i.test(email);

/** The statuses the person sets themselves (a confirm, an unsubscribe): the user's `newsletter` field follows them. */
const MIRRORED = new Set<NewsletterStatus>(['subscribed', 'unsubscribed']);

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export default factories.createCoreService(UID, ({ strapi }: { strapi: any }) => {
  const config = (): NewsletterConfig => strapi.config.get('newsletter') as NewsletterConfig;
  const rows = () => strapi.db.query(UID);

  let providerFor: { config: NewsletterConfig; provider: NewsletterProvider | null } | undefined;
  /** The configured adapter (rebuilt when the configuration object changes: tests). */
  const provider = (): NewsletterProvider | null => {
    const current = config();
    if (!providerFor || providerFor.config !== current) providerFor = { config: current, provider: createProvider(current) };
    return providerFor.provider;
  };

  async function locales(): Promise<{ codes: string[]; defaultLocale: string }> {
    const i18n = strapi.plugin('i18n')?.service('locales');
    if (!i18n) return { codes: ['en'], defaultLocale: 'en' };
    const all = (await i18n.find()) as Array<{ code: string }>;
    const defaultLocale = (await i18n.getDefaultLocale()) ?? 'en';
    return { codes: all.map((locale) => locale.code), defaultLocale };
  }

  /** A known locale, else the default one. */
  async function siteLocale(locale: string | null | undefined) {
    const { codes, defaultLocale } = await locales();
    return { locale: locale && codes.includes(locale) ? locale : defaultLocale, defaultLocale };
  }

  async function linksFor(subscriber: Subscriber, withConfirm: boolean) {
    const settings = config();
    const { locale, defaultLocale } = await siteLocale(subscriber.preferredLocale);
    const prefix = locale === defaultLocale ? '' : `/${locale}`;
    return newsletterLinks(settings.clientUrl, prefix, {
      unsubscribe: unsubscribeToken(settings.tokenSecret, subscriber.documentId),
      ...(withConfirm && {
        confirm: confirmToken(
          settings.tokenSecret,
          subscriber.documentId,
          confirmExpiry(subscriber.requestedAt ?? new Date(), settings.confirmTtlSeconds),
        ),
      }),
    });
  }

  async function send(subscriber: Subscriber, mail: { subject: string; text: string; html: string; headers: Record<string, string> }) {
    const settings = config();
    try {
      await strapi
        .plugin('email')
        .service('email')
        .send({ to: subscriber.email, ...(settings.from && { from: settings.from }), ...mail });
    } catch (error) {
      strapi.log.error(`[newsletter] email to subscriber ${subscriber.documentId} failed: ${errorText(error)}`);
    }
  }

  async function sendConfirmation(subscriber: Subscriber) {
    const links = await linksFor(subscriber, true);
    await send(subscriber, confirmationEmail(subscriber.preferredLocale, links, config().confirmTtlSeconds));
  }

  async function sendWelcome(subscriber: Subscriber) {
    if (!config().sendWelcome) return;
    await send(subscriber, welcomeEmail(subscriber.preferredLocale, await linksFor(subscriber, false)));
  }

  /** Queue fields for a status change (none without a provider, or for `pending`). */
  function queueFields(data: Record<string, unknown>) {
    if (!provider() || data.subscriptionStatus === 'pending') return data;
    data.syncPending = true;
    data.syncAttempts = 0;
    data.nextSyncAt = new Date();
    return data;
  }

  const inFlight = new Set<number>();

  /** One provider sync of one record; failures are stored and retried later with backoff. */
  async function syncOne(subscriber: Subscriber): Promise<'synced' | 'retry' | 'failed' | 'skipped'> {
    const adapter = provider();
    if (!adapter || subscriber.subscriptionStatus === 'pending') {
      await rows().update({ where: { id: subscriber.id }, data: { syncPending: false, nextSyncAt: null } });
      return 'skipped';
    }
    if (inFlight.has(subscriber.id)) return 'skipped';
    inFlight.add(subscriber.id);
    try {
      const { providerId } = await adapter.sync({
        email: subscriber.email,
        locale: subscriber.preferredLocale,
        providerId: subscriber.providerId,
        status: subscriber.subscriptionStatus === 'subscribed' ? 'subscribed' : 'unsubscribed',
      });
      await rows().update({
        where: { id: subscriber.id },
        data: {
          syncPending: false,
          syncAttempts: 0,
          nextSyncAt: null,
          syncError: null,
          lastSyncedAt: new Date(),
          ...(providerId && { providerId }),
        },
      });
      return 'synced';
    } catch (error) {
      const settings = config();
      const attempts = (subscriber.syncAttempts ?? 0) + 1;
      const retryable = !(error instanceof ProviderError) || error.retryable;
      const giveUp = !retryable || attempts >= settings.sync.maxAttempts;
      // No address in the stored error (it shows in the admin and the CSV export).
      const message = errorText(error).slice(0, 1000);
      await rows().update({
        where: { id: subscriber.id },
        data: {
          syncAttempts: attempts,
          syncError: giveUp ? `Gave up after ${attempts} attempt${attempts === 1 ? '' : 's'}: ${message}` : message,
          syncPending: !giveUp,
          nextSyncAt: giveUp ? null : new Date(Date.now() + backoffSeconds(attempts, settings.sync.baseDelay, settings.sync.maxDelay) * 1000),
        },
      });
      const status = error instanceof ProviderError && error.status ? `, status ${error.status}` : '';
      strapi.log.warn(`[newsletter] sync of subscriber ${subscriber.documentId} failed (attempt ${attempts}${status}${giveUp ? ', giving up' : ''})`);
      return giveUp ? 'failed' : 'retry';
    } finally {
      inFlight.delete(subscriber.id);
    }
  }

  /** Right after a status change, without waiting for the cron (its failure is the cron's to retry). */
  function syncSoon(subscriber: Subscriber) {
    if (!provider() || subscriber.subscriptionStatus === 'pending') return;
    void syncOne(subscriber).catch((error) => strapi.log.error(`[newsletter] sync of subscriber ${subscriber.documentId} failed: ${errorText(error)}`));
  }

  async function byEmail(email: string): Promise<Subscriber | null> {
    return rows().findOne({ where: { email: email.trim().toLowerCase() } });
  }

  async function byDocumentId(documentId: string): Promise<Subscriber | null> {
    return rows().findOne({ where: { documentId } });
  }

  async function update(subscriber: Subscriber, data: Record<string, unknown>): Promise<Subscriber> {
    return rows().update({ where: { id: subscriber.id }, data });
  }

  /** An unsubscribed address asked again after its opt-out: a confirmation is out, the opt-out still holds. */
  const askedAgain = (subscriber: Subscriber) =>
    subscriber.subscriptionStatus === 'unsubscribed' &&
    Boolean(subscriber.requestedAt) &&
    (!subscriber.unsubscribedAt || new Date(subscriber.requestedAt!).getTime() > new Date(subscriber.unsubscribedAt).getTime());

  /** The confirmation, after the caller has answered (SMTP is slow: every path takes about the same time). */
  function confirmationSoon(subscriber: Subscriber) {
    void sendConfirmation(subscriber).catch((error) =>
      strapi.log.error(`[newsletter] confirmation for subscriber ${subscriber.documentId} failed: ${errorText(error)}`),
    );
  }

  return {
    queueFields,
    syncOne,

    /**
     * A sign-up from a form: creates or refreshes a pending record and sends
     * the confirmation (after the caller answers). Already subscribed:
     * nothing. Bounced: nothing (suppressed). Unsubscribed: a confirmation,
     * the record stays unsubscribed until it is confirmed. A confirmation went
     * out less than `emailCooldown` ago: refreshed, no new email. The caller
     * answers the same whatever happened here.
     */
    async subscribe(
      input: NewsletterSubscribeRequest & { ipHash?: string },
      source: NewsletterSource,
    ): Promise<'created' | 'refreshed' | 'cooldown' | 'subscribed' | 'suppressed'> {
      const settings = config();
      const email = input.email.trim().toLowerCase();
      const { locale } = await siteLocale(input.locale);
      const existing = await byEmail(email);
      if (existing?.subscriptionStatus === 'subscribed') return 'subscribed';
      if (existing?.subscriptionStatus === 'bounced') return 'suppressed';

      const now = new Date();
      const sentBefore = existing && (existing.subscriptionStatus === 'pending' || askedAgain(existing)) && existing.requestedAt;
      const lastSent = sentBefore ? new Date(existing.requestedAt!).getTime() : 0;
      const cooldown = lastSent > 0 && now.getTime() - lastSent < settings.rateLimit.emailCooldown * 1000;

      const fields = {
        preferredLocale: locale,
        consentText: input.consentText || null,
        consentVersion: settings.consentVersion,
        ipHash: input.ipHash ?? null,
        ...(cooldown ? {} : { requestedAt: now }),
      };
      let subscriber: Subscriber;
      if (!existing) {
        subscriber = await rows().create({ data: { email, subscriptionStatus: 'pending', source, ...fields, requestedAt: now, syncPending: false } });
      } else if (existing.subscriptionStatus === 'unsubscribed') {
        // The opt-out (status, unsubscribedAt, provider state) holds until the new link is confirmed.
        subscriber = await update(existing, fields);
      } else {
        subscriber = await update(existing, { ...fields, source, syncPending: false });
      }

      if (cooldown) return 'cooldown';
      confirmationSoon(subscriber);
      return existing ? 'refreshed' : 'created';
    },

    /** The confirmation link: pending -> subscribed (idempotent), then the optional welcome. */
    async confirm(token: string): Promise<Subscriber> {
      const settings = config();
      const verified = verifyConfirmToken(settings.tokenSecret, token);
      if (!verified.ok) throw new NewsletterTokenError((verified as { reason: TokenError }).reason);
      const subscriber = await byDocumentId(verified.value.documentId);
      if (!subscriber) throw new NewsletterTokenError('invalid');
      if (subscriber.subscriptionStatus === 'subscribed') return subscriber;
      // Only the latest sign-up's link: an older one (or one from before an unsubscribe) is retired.
      const current = subscriber.requestedAt ? confirmExpiry(subscriber.requestedAt, settings.confirmTtlSeconds) : NaN;
      const awaiting = subscriber.subscriptionStatus === 'pending' || askedAgain(subscriber);
      if (!awaiting || current !== verified.value.expires) throw new NewsletterTokenError('invalid');

      const confirmed = await update(subscriber, queueFields({ subscriptionStatus: 'subscribed', confirmedAt: new Date(), unsubscribedAt: null, syncError: null }));
      strapi.log.info(`[newsletter] subscriber ${confirmed.documentId} confirmed`);
      syncSoon(confirmed);
      void sendWelcome(confirmed);
      return confirmed;
    },

    /** Who an unsubscribe link belongs to, without changing anything. */
    async checkUnsubscribe(token: string): Promise<Subscriber> {
      const verified = verifyUnsubscribeToken(config().tokenSecret, token);
      if (!verified.ok) throw new NewsletterTokenError((verified as { reason: TokenError }).reason);
      const subscriber = await byDocumentId(verified.value.documentId);
      if (!subscriber) throw new NewsletterTokenError('invalid');
      return subscriber;
    },

    /** The unsubscribe link's POST (the site's button or a mail client's one-click). Idempotent. */
    async unsubscribe(token: string): Promise<Subscriber> {
      const subscriber = await this.checkUnsubscribe(token);
      return this.unsubscribeRecord(subscriber);
    },

    async unsubscribeRecord(subscriber: Subscriber): Promise<Subscriber> {
      if (subscriber.subscriptionStatus === 'unsubscribed' || subscriber.subscriptionStatus === 'bounced') return subscriber;
      const wasSynced = subscriber.subscriptionStatus === 'subscribed';
      const data: Record<string, unknown> = { subscriptionStatus: 'unsubscribed', unsubscribedAt: new Date() };
      // A pending address was never sent to the provider.
      if (wasSynced) queueFields(data);
      else data.syncPending = false;
      const updated = await update(subscriber, data);
      strapi.log.info(`[newsletter] subscriber ${updated.documentId} unsubscribed`);
      if (wasSynced) syncSoon(updated);
      return updated;
    },

    /**
     * The profile's newsletter switch (auth-extras PUT /auth/profile). On: an
     * address the user already confirmed is subscribed at once; otherwise a
     * pending sign-up and a confirmation email. Off: unsubscribed. Answers
     * what the user's `newsletter` field should hold.
     */
    async setUserPreference(user: { id: number; email?: string | null; confirmed?: boolean | null; language?: string | null }, wants: boolean): Promise<boolean> {
      if (!NEWSLETTER_FEATURES.enabled) return wants;
      const email = user.email?.trim().toLowerCase();
      // No address to send to (a phone sign-up): the preference is kept on the profile only.
      if (undeliverable(email)) return wants;
      const existing = await byEmail(email!);
      if (!wants) {
        if (existing) await this.unsubscribeRecord(existing);
        return false;
      }
      if (existing?.subscriptionStatus === 'subscribed') {
        await update(existing, { user: user.id, syncPending: existing.syncPending ?? false });
        return true;
      }
      // Mail to it bounces: suppressed, the switch stays off.
      if (existing?.subscriptionStatus === 'bounced') return false;
      const settings = config();
      const { locale } = await siteLocale(user.language);
      const base = {
        email: email!,
        user: user.id,
        source: 'profile',
        preferredLocale: locale,
        consentText: 'Newsletter switch in the account profile',
        consentVersion: settings.consentVersion,
        requestedAt: new Date(),
      };
      if (user.confirmed) {
        // The address is proven (sign-up confirmation, magic link or a trusted OAuth provider): no second opt-in.
        const data = queueFields({ ...base, subscriptionStatus: 'subscribed', confirmedAt: new Date(), unsubscribedAt: null });
        const subscriber: Subscriber = existing ? await update(existing, data) : await rows().create({ data: { syncPending: false, ...data } });
        syncSoon(subscriber);
        return true;
      }
      // Unconfirmed address: a confirmation first. An earlier opt-out holds until it is confirmed.
      const data =
        existing?.subscriptionStatus === 'unsubscribed'
          ? { ...base, source: existing.source }
          : { ...base, subscriptionStatus: 'pending', confirmedAt: null, syncPending: false };
      const subscriber: Subscriber = existing ? await update(existing, data) : await rows().create({ data });
      confirmationSoon(subscriber);
      return true;
    },

    /**
     * The user with this address follows what the person did: a
     * confirmation turns `newsletter` on, an unsubscribe turns it off. A
     * pending sign-up (anyone may type an address) and a bounce change
     * nothing.
     */
    async mirrorUser(subscriber: Pick<Subscriber, 'email' | 'subscriptionStatus'>) {
      if (!subscriber.email || !MIRRORED.has(subscriber.subscriptionStatus)) return;
      const wants = subscriber.subscriptionStatus === 'subscribed';
      const user = await strapi.db.query(USER_UID).findOne({ where: { email: subscriber.email.toLowerCase() }, select: ['id', 'newsletter'] });
      if (user && Boolean(user.newsletter) !== wants) {
        await strapi.db.query(USER_UID).update({ where: { id: user.id }, data: { newsletter: wants } });
      }
    },

    /** Provider notifications (webhooks): unsubscribes and bounces, already on the provider's side. */
    async applyProviderEvents(events: WebhookEvent[]): Promise<number> {
      let applied = 0;
      for (const event of events) {
        const subscriber = await byEmail(event.email);
        if (!subscriber) continue;
        const status = event.event === 'bounced' ? 'bounced' : 'unsubscribed';
        if (subscriber.subscriptionStatus === status) continue;
        await update(subscriber, {
          subscriptionStatus: status,
          unsubscribedAt: new Date(),
          // The provider already knows: nothing to send back.
          syncPending: false,
          nextSyncAt: null,
          lastSyncedAt: new Date(),
        });
        applied += 1;
      }
      if (applied) strapi.log.info(`[newsletter] ${applied} provider event(s) applied`);
      return applied;
    },

    /** The cron: every record due for a sync, oldest first, one batch. */
    async processQueue(now = new Date()) {
      if (!provider()) return { synced: 0, retry: 0, failed: 0 };
      const due: Subscriber[] = await rows().findMany({
        where: { syncPending: true, $or: [{ nextSyncAt: { $null: true } }, { nextSyncAt: { $lte: now } }] },
        orderBy: { nextSyncAt: 'asc' },
        limit: config().sync.batchSize,
      });
      const counts = { synced: 0, retry: 0, failed: 0 };
      for (const subscriber of due) {
        const outcome = await syncOne(subscriber);
        if (outcome !== 'skipped') counts[outcome] += 1;
      }
      return counts;
    },

    /**
     * Pending sign-ups older than the retention (30 days): deleted. Never a
     * record with a past opt-out (`unsubscribedAt`): it is the proof of the
     * opt-out and keeps the address suppressed.
     */
    async purgePending(now = new Date()): Promise<number> {
      const before = new Date(now.getTime() - config().pendingRetentionDays * 24 * 3600 * 1000);
      const stale = await rows().findMany({
        where: {
          subscriptionStatus: 'pending',
          unsubscribedAt: { $null: true },
          $or: [{ requestedAt: { $lt: before } }, { requestedAt: { $null: true }, createdAt: { $lt: before } }],
        },
        select: ['id'],
      });
      if (stale.length === 0) return 0;
      await rows().deleteMany({ where: { id: { $in: stale.map((row: { id: number }) => row.id) } } });
      strapi.log.info(`[newsletter] purged ${stale.length} unconfirmed sign-up(s)`);
      return stale.length;
    },

    /** GDPR erasure on the provider's side (the record's delete calls it). Errors are logged. */
    async removeFromProvider(row: Pick<Subscriber, 'email' | 'subscriptionStatus' | 'providerId'>) {
      const adapter = provider();
      // Never sent there: a pending address without a provider id.
      if (!adapter || (row.subscriptionStatus === 'pending' && !row.providerId)) return;
      try {
        await adapter.remove({ email: row.email, providerId: row.providerId });
      } catch (error) {
        const status = error instanceof ProviderError && error.status ? ` (status ${error.status})` : '';
        strapi.log.error(`[newsletter] erasing a subscriber at ${adapter.name} failed${status}, erase it there by hand: ${errorText(error)}`);
      }
    },

    /**
     * Users whose profile says `newsletter: true` from before subscribers
     * existed: one subscriber each, once (an address already known is left
     * alone). Confirmed addresses are subscribed; the others are pending
     * without an email (no mass mailing at boot) and expire like any other.
     */
    async migrateUserFlags(): Promise<number> {
      const users = (await strapi.db.query(USER_UID).findMany({
        where: { newsletter: true },
        select: ['id', 'email', 'confirmed', 'language'],
      })) as Array<{ id: number; email: string | null; confirmed: boolean | null; language: string | null }>;
      let created = 0;
      for (const user of users) {
        const email = user.email?.trim().toLowerCase();
        if (undeliverable(email) || (await byEmail(email!))) continue;
        const { locale } = await siteLocale(user.language);
        const now = new Date();
        await rows().create({
          data: queueFields({
            email,
            user: user.id,
            source: 'profile',
            preferredLocale: locale,
            subscriptionStatus: user.confirmed ? 'subscribed' : 'pending',
            consentText: 'Newsletter switch in the account profile (before double opt-in)',
            consentVersion: 'migrated',
            requestedAt: now,
            confirmedAt: user.confirmed ? now : null,
            syncPending: false,
          }),
        });
        created += 1;
      }
      if (created) strapi.log.info(`[newsletter] ${created} profile opt-in(s) migrated to subscribers`);
      return created;
    },

    /**
     * Every subscriber as CSV (the admin's export), oldest first. The
     * `status` and `locale` columns keep their names from before the
     * attributes were renamed (`subscriptionStatus`, `preferredLocale`:
     * Strapi 5 reserves `status` and `locale`), so imports built on the
     * file keep working.
     */
    async exportCsv(): Promise<string> {
      const columns = [
        'email',
        'status',
        'source',
        'locale',
        'requestedAt',
        'confirmedAt',
        'unsubscribedAt',
        'consentVersion',
        'consentText',
        'providerId',
        'lastSyncedAt',
        'syncError',
      ] as const;
      const cell = (value: unknown) => {
        if (value === null || value === undefined) return '';
        let text = value instanceof Date ? value.toISOString() : String(value);
        // No formula injection when opened in a spreadsheet.
        if (/^[=+\-@\t\r]/.test(text)) text = `'${text}`;
        return /[",\n\r]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
      };
      const field: Partial<Record<(typeof columns)[number], string>> = { status: 'subscriptionStatus', locale: 'preferredLocale' };
      const lines = [columns.join(',')];
      const pageSize = 500;
      for (let offset = 0; ; offset += pageSize) {
        const page = (await rows().findMany({ orderBy: { id: 'asc' }, offset, limit: pageSize })) as Array<Record<string, unknown>>;
        for (const row of page) lines.push(columns.map((column) => cell(row[field[column] ?? column])).join(','));
        if (page.length < pageSize) break;
      }
      return `${lines.join('\r\n')}\r\n`;
    },

    /** Counts per status, for the dashboard. */
    async counts(): Promise<Record<NewsletterStatus, number>> {
      const statuses: NewsletterStatus[] = ['pending', 'subscribed', 'unsubscribed', 'bounced'];
      const values = await Promise.all(statuses.map((status) => rows().count({ where: { subscriptionStatus: status } })));
      return Object.fromEntries(statuses.map((status, i) => [status, Number(values[i]) || 0])) as Record<NewsletterStatus, number>;
    },

    provider,
  };
});
