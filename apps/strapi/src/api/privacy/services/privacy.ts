/**
 * Personal data (GDPR rights of access and erasure) and the inbox retention.
 *
 * One person ("subject") is a set of email addresses and phone numbers, and
 * their account when there is one. Each place holding personal data is a
 * source that exports what it has for the subject and erases it:
 *
 * - built in: newsletter subscriber, contact messages, lead form submissions;
 * - plugins: any plugin with a `privacy` service whose `sources()` returns
 *   more (auth-extras: the account, identities, sessions and pending codes;
 *   workflow-example: requests and comments).
 *
 * Used by auth-extras (`GET /auth/me/export`, `DELETE /auth/me`) and by the
 * super-admin routes (`/admin/privacy/*`, src/utils/privacy-admin.ts). The
 * daily cron (`purgeExpired`) deletes inbox entries past retention. See
 * README "Personal data".
 */
import type { ConsentLogConfig } from '../../../utils/consent-log';
import { retentionCutoff } from '../../../utils/consent-log';
import type { ContactConfig } from '../../../utils/contact';

const USER_UID = 'plugin::users-permissions.user';
const NEWSLETTER_UID = 'api::newsletter-subscriber.newsletter-subscriber';
const CONTACT_UID = 'api::contact-message.contact-message';
const LEAD_UID = 'api::lead-form-submission.lead-form-submission';
const CONSENT_UID = 'api::consent-record.consent-record';

export const EXPORT_FORMAT = 'cms-personal-data/1';

/** Who the data is about. Emails lower-cased; no placeholder (`…@phone.invalid`) addresses. */
export interface PrivacySubject {
  emails: string[];
  phones: string[];
  /** The users-permissions user, when the person has an account. */
  userId: number | null;
}

export interface EraseResult {
  deleted?: number;
  anonymized?: number;
}

export interface PersonalDataSource {
  /** Key of the source in the export's `data`. */
  name: string;
  /** Erasure order, lowest first; the account itself goes last (100). */
  order?: number;
  /** More addresses and numbers of the same person (the account's sign-in identities). */
  expand?(subject: PrivacySubject): Promise<{ emails?: string[]; phones?: string[] }>;
  /** What the source holds about the subject; null, undefined or [] when nothing. Never secrets. */
  export(subject: PrivacySubject): Promise<unknown>;
  erase(subject: PrivacySubject): Promise<EraseResult>;
}

/** Addresses no mail reaches: phone sign-ups' placeholders. */
const undeliverable = (email: string) => /\.invalid$/i.test(email);

const iso = (value: unknown) => (value instanceof Date ? value.toISOString() : (value ?? null));

/** `{ email: { $eqi } }` for each address (stored as typed, compared case-insensitively). */
const byEmails = (field: string, emails: string[]) => ({ $or: emails.map((email) => ({ [field]: { $eqi: email } })) });

/**
 * The listed fields of a row. `from` maps an export key to the attribute it
 * reads: the export keeps `status` and `locale`, the attributes are
 * `subscriptionStatus`, `inboxStatus` and `preferredLocale` (Strapi 5
 * reserves `status` and `locale`), so exports keep their shape.
 */
const pick = (row: Record<string, unknown>, keys: readonly string[], from: Record<string, string> = {}) =>
  Object.fromEntries(keys.map((key) => [key, iso(row[from[key] ?? key])]));

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export default ({ strapi }: { strapi: any }) => {
  const query = (uid: string) => strapi.db.query(uid);
  const has = (uid: string) => Boolean(strapi.contentTypes?.[uid]);

  const newsletter: PersonalDataSource = {
    name: 'newsletter',
    order: 10,
    async export(subject) {
      if (!has(NEWSLETTER_UID)) return [];
      const rows = await findSubscribers(subject);
      return rows.map((row: Record<string, unknown>) =>
        pick(row, ['email', 'status', 'source', 'locale', 'requestedAt', 'confirmedAt', 'unsubscribedAt', 'consentText', 'consentVersion', 'providerId', 'lastSyncedAt', 'createdAt'], {
          status: 'subscriptionStatus',
          locale: 'preferredLocale',
        }),
      );
    },
    /**
     * Deleted through the newsletter's own lifecycle (one row at a time): the
     * address is erased at the newsletter provider too.
     */
    async erase(subject) {
      if (!has(NEWSLETTER_UID)) return {};
      const rows = await findSubscribers(subject);
      for (const row of rows) await query(NEWSLETTER_UID).delete({ where: { id: row.id } });
      return { deleted: rows.length };
    },
  };

  async function findSubscribers(subject: PrivacySubject) {
    const or: Record<string, unknown>[] = [];
    if (subject.emails.length) or.push(byEmails('email', subject.emails));
    if (subject.userId) or.push({ user: { id: subject.userId } });
    if (!or.length) return [];
    return query(NEWSLETTER_UID).findMany({ where: { $or: or }, orderBy: { id: 'asc' } });
  }

  /**
   * Contact messages and lead submissions are deleted, not anonymized: what
   * is left of a message without its sender is still the sender's words.
   */
  const contactMessages: PersonalDataSource = {
    name: 'contactMessages',
    order: 20,
    async export(subject) {
      if (!subject.emails.length) return [];
      const rows = await query(CONTACT_UID).findMany({ where: byEmails('email', subject.emails), orderBy: { createdAt: 'asc' } });
      return rows.map((row: Record<string, unknown>) =>
        pick(row, ['name', 'email', 'company', 'subject', 'message', 'consent', 'status', 'pagePath', 'pageLocale', 'userAgent', 'createdAt'], { status: 'inboxStatus' }),
      );
    },
    async erase(subject) {
      if (!subject.emails.length) return {};
      const { count } = await query(CONTACT_UID).deleteMany({ where: byEmails('email', subject.emails) });
      return { deleted: Number(count) || 0 };
    },
  };

  const leadFormSubmissions: PersonalDataSource = {
    name: 'leadFormSubmissions',
    order: 20,
    async export(subject) {
      if (!subject.emails.length) return [];
      const rows = await query(LEAD_UID).findMany({ where: byEmails('email', subject.emails), orderBy: { createdAt: 'asc' } });
      return rows.map((row: Record<string, unknown>) => pick(row, ['email', 'location', 'status', 'createdAt'], { status: 'inboxStatus' }));
    },
    async erase(subject) {
      if (!subject.emails.length) return {};
      const { count } = await query(LEAD_UID).deleteMany({ where: byEmails('email', subject.emails) });
      return { deleted: Number(count) || 0 };
    },
  };

  /** Every source: the built-in ones, then each plugin's `privacy` service's, in erasure order. */
  function sources(): PersonalDataSource[] {
    const fromPlugins: PersonalDataSource[] = [];
    for (const name of Object.keys(strapi.plugins ?? {})) {
      let service;
      try {
        service = strapi.plugin(name)?.service?.('privacy');
      } catch {
        service = undefined;
      }
      if (typeof service?.sources === 'function') fromPlugins.push(...(service.sources() as PersonalDataSource[]));
    }
    return [newsletter, contactMessages, leadFormSubmissions, ...fromPlugins].sort((a, b) => (a.order ?? 50) - (b.order ?? 50));
  }

  const normalizeEmails = (emails: Array<string | null | undefined>) =>
    [...new Set(emails.filter((e): e is string => typeof e === 'string' && e.trim() !== '').map((e) => e.trim().toLowerCase()))].filter(
      (email) => !undeliverable(email),
    );

  return {
    sources,

    /**
     * The person behind an account (`userId`) or an address (`email`): the
     * account's email (once confirmed) and phone, then what the sources add
     * (verified identities). An address that belongs to a confirmed account
     * brings the account in. An unconfirmed address proves nothing: anyone
     * can sign up with someone else's, and must not read or erase their data.
     */
    async subjectFor({ userId, email }: { userId?: number; email?: string }): Promise<PrivacySubject> {
      let user: { id: number; email?: string | null; phoneNumber?: string | null; confirmed?: boolean | null } | null = null;
      const fields = ['id', 'email', 'phoneNumber', 'confirmed'];
      if (userId) {
        user = await query(USER_UID).findOne({ where: { id: userId }, select: fields });
      } else if (email) {
        user = await query(USER_UID).findOne({ where: { email: { $eqi: email.trim() }, confirmed: true }, select: fields });
      }
      const subject: PrivacySubject = {
        emails: normalizeEmails([email, user?.confirmed ? user.email : null]),
        phones: user?.phoneNumber ? [user.phoneNumber] : [],
        userId: user?.id ?? null,
      };
      for (const source of sources()) {
        if (!source.expand) continue;
        const more = await source.expand(subject);
        subject.emails = normalizeEmails([...subject.emails, ...(more.emails ?? [])]);
        subject.phones = [...new Set([...subject.phones, ...(more.phones ?? [])])];
      }
      return subject;
    },

    /** Everything the sources hold about the subject, as one JSON document. */
    async exportFor(subject: PrivacySubject) {
      const data: Record<string, unknown> = {};
      for (const source of sources()) data[source.name] = (await source.export(subject)) ?? null;
      return {
        format: EXPORT_FORMAT,
        exportedAt: new Date().toISOString(),
        subject: { emails: subject.emails, phones: subject.phones },
        data,
      };
    },

    /** Erases the subject from every source, the account last. Answers what each source did. */
    async eraseFor(subject: PrivacySubject): Promise<Record<string, EraseResult>> {
      const results: Record<string, EraseResult> = {};
      for (const source of sources()) results[source.name] = await source.erase(subject);
      return results;
    },

    /**
     * The daily retention purge: contact messages and lead form submissions
     * older than CONTACT_RETENTION_DAYS, consent records older than
     * CONSENT_LOG_RETENTION_DAYS (also purged as new ones come in). 0 keeps
     * them forever.
     */
    async purgeExpired(now = Date.now()) {
      const contact = strapi.config.get('contact') as ContactConfig;
      const consent = strapi.config.get('consent') as ConsentLogConfig | undefined;
      const counts = { contactMessages: 0, leadFormSubmissions: 0, consentRecords: 0 };
      const inboxCutoff = retentionCutoff(contact.retentionDays, now);
      if (inboxCutoff) {
        const where = { createdAt: { $lt: inboxCutoff } };
        counts.contactMessages = Number((await query(CONTACT_UID).deleteMany({ where })).count) || 0;
        counts.leadFormSubmissions = Number((await query(LEAD_UID).deleteMany({ where })).count) || 0;
      }
      const consentCutoff = consent ? retentionCutoff(consent.retentionDays, now) : null;
      if (consentCutoff && has(CONSENT_UID)) {
        counts.consentRecords = Number((await query(CONSENT_UID).deleteMany({ where: { createdAt: { $lt: consentCutoff } } })).count) || 0;
      }
      const total = counts.contactMessages + counts.leadFormSubmissions + counts.consentRecords;
      if (total) {
        strapi.log.info(
          `[privacy] retention: ${counts.contactMessages} contact message(s), ${counts.leadFormSubmissions} lead submission(s), ${counts.consentRecords} consent record(s) deleted`,
        );
      }
      return counts;
    },
  };
};
