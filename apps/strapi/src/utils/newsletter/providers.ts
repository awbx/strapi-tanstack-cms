/**
 * Newsletter providers: where confirmed subscribers are copied to, so
 * newsletters are sent from there. Chosen with NEWSLETTER_PROVIDER:
 *
 * - `none`: subscribers live in Strapi only (export them as CSV from the admin).
 * - `brevo`: Brevo contacts API v3 (https://developers.brevo.com/reference).
 * - `listmonk`: a self-hosted listmonk (https://listmonk.app/docs/apis/subscribers/).
 * - `mailchimp`: Mailchimp Marketing API 3.0 list members.
 * - `resend`: Resend audience contacts.
 *
 * Plain fetch against the official HTTP APIs, no SDK. Each adapter:
 * `sync` puts the address on the list as subscribed or unsubscribed and
 * answers its id there, `remove` erases it (GDPR), `parseWebhook` reads the
 * provider's unsubscribe and bounce notifications.
 *
 * Self-contained (node:crypto, type-only imports) so it is unit-tested
 * directly with fetch mocked.
 */
import crypto from 'node:crypto';

import type { NewsletterConfig } from './config';

export interface ProviderContact {
  email: string;
  locale?: string | null;
  /** The id the provider gave it on an earlier sync. */
  providerId?: string | null;
  status: 'subscribed' | 'unsubscribed';
}

export interface WebhookEvent {
  email: string;
  event: 'unsubscribed' | 'bounced';
}

export interface NewsletterProvider {
  name: string;
  sync(contact: ProviderContact): Promise<{ providerId?: string | null }>;
  remove(contact: { email: string; providerId?: string | null }): Promise<void>;
  parseWebhook(body: unknown): WebhookEvent[];
}

/** A failed provider call. `retryable`: network, 429 and 5xx; other 4xx will not get better by retrying. */
export class ProviderError extends Error {
  readonly status?: number;
  readonly retryable: boolean;

  constructor(message: string, status?: number, retryable = true) {
    super(message);
    this.name = 'ProviderError';
    this.status = status;
    this.retryable = retryable;
  }
}

type Fetch = typeof fetch;

interface JsonCall {
  method: string;
  url: string;
  headers: Record<string, string>;
  body?: unknown;
  /** Statuses that are not errors (e.g. 404 on delete). */
  accept?: number[];
}

async function call(fetchImpl: Fetch, provider: string, { method, url, headers, body, accept = [] }: JsonCall) {
  let response: Response;
  try {
    response = await fetchImpl(url, {
      method,
      headers: { accept: 'application/json', ...(body !== undefined && { 'content-type': 'application/json' }), ...headers },
      ...(body !== undefined && { body: JSON.stringify(body) }),
      signal: AbortSignal.timeout(10_000),
    });
  } catch (error) {
    throw new ProviderError(`${provider}: ${method} failed: ${(error as Error).message}`);
  }
  const text = await response.text().catch(() => '');
  let json: unknown = null;
  try {
    json = text ? JSON.parse(text) : null;
  } catch {
    json = null;
  }
  if (!response.ok && !accept.includes(response.status)) {
    const detail = (json as { message?: string; detail?: string } | null)?.message ?? (json as { detail?: string } | null)?.detail ?? text.slice(0, 200);
    const retryable = response.status === 429 || response.status >= 500;
    throw new ProviderError(`${provider}: ${method} ${new URL(url).pathname} answered ${response.status}${detail ? `: ${detail}` : ''}`, response.status, retryable);
  }
  return { status: response.status, json };
}

const asRecord = (value: unknown): Record<string, unknown> => (value && typeof value === 'object' ? (value as Record<string, unknown>) : {});
const asList = (body: unknown): unknown[] => (Array.isArray(body) ? body : [body]);
const emailOf = (value: unknown) => (typeof value === 'string' && value.includes('@') ? value.trim().toLowerCase() : null);

const UNSUBSCRIBE = /unsub/i;
const BOUNCE = /hard.?bounce|bounced|spam|complain|blocked|invalid|cleaned/i;

function classify(kind: unknown): WebhookEvent['event'] | null {
  const name = String(kind ?? '');
  if (UNSUBSCRIBE.test(name)) return 'unsubscribed';
  if (BOUNCE.test(name)) return 'bounced';
  return null;
}

/** `{ event | type, email }` objects, alone or in an array: Brevo, and the generic shape for others. */
function genericEvents(body: unknown): WebhookEvent[] {
  const events: WebhookEvent[] = [];
  for (const item of asList(body)) {
    const record = asRecord(item);
    const subscriber = asRecord(record.subscriber);
    const email = emailOf(record.email) ?? emailOf(subscriber.email);
    const event = classify(record.event ?? record.type);
    if (email && event) events.push({ email, event });
  }
  return events;
}

// ─── Brevo ────────────────────────────────────────────────────────────────────

export function brevoProvider(config: NonNullable<NewsletterConfig['brevo']>, fetchImpl: Fetch = fetch): NewsletterProvider {
  const headers = { 'api-key': config.apiKey };
  const contactUrl = (email: string) => `${config.baseUrl}/contacts/${encodeURIComponent(email)}`;
  return {
    name: 'brevo',
    async sync(contact) {
      if (contact.status === 'subscribed') {
        // Creates the contact, or adds the list to an existing one (updateEnabled).
        const { json } = await call(fetchImpl, 'brevo', {
          method: 'POST',
          url: `${config.baseUrl}/contacts`,
          headers,
          body: {
            email: contact.email,
            listIds: [config.listId],
            updateEnabled: true,
            ...(contact.locale && { attributes: { LOCALE: contact.locale } }),
          },
        });
        const id = asRecord(json).id;
        return { providerId: id !== undefined ? String(id) : (contact.providerId ?? null) };
      }
      // Off the list; unknown to Brevo is fine.
      await call(fetchImpl, 'brevo', {
        method: 'PUT',
        url: contactUrl(contact.email),
        headers,
        body: { unlinkListIds: [config.listId] },
        accept: [404],
      });
      return { providerId: contact.providerId ?? null };
    },
    async remove({ email }) {
      await call(fetchImpl, 'brevo', { method: 'DELETE', url: contactUrl(email), headers, accept: [404] });
    },
    parseWebhook: genericEvents,
  };
}

// ─── listmonk ─────────────────────────────────────────────────────────────────

export function listmonkProvider(config: NonNullable<NewsletterConfig['listmonk']>, fetchImpl: Fetch = fetch): NewsletterProvider {
  // listmonk v4+: an API user and its token.
  const headers = { authorization: `token ${config.username}:${config.token}` };
  const api = `${config.url}/api`;

  async function findId(email: string, known?: string | null): Promise<string | null> {
    if (known) return known;
    // `query` is an SQL expression: the address is quoted, its quotes doubled.
    const query = `subscribers.email = '${email.replace(/'/g, "''")}'`;
    const { json } = await call(fetchImpl, 'listmonk', {
      method: 'GET',
      url: `${api}/subscribers?per_page=1&query=${encodeURIComponent(query)}`,
      headers,
    });
    const first = (asRecord(asRecord(json).data).results as Array<{ id?: number }> | undefined)?.[0];
    return first?.id !== undefined ? String(first.id) : null;
  }

  const lists = (ids: string[], action: 'add' | 'unsubscribe') =>
    call(fetchImpl, 'listmonk', {
      method: 'PUT',
      url: `${api}/subscribers/lists`,
      headers,
      body: { ids: ids.map(Number), action, target_list_ids: [config.listId], ...(action === 'add' && { status: 'confirmed' }) },
    });

  return {
    name: 'listmonk',
    async sync(contact) {
      if (contact.status === 'subscribed') {
        const known = contact.providerId ?? null;
        if (!known) {
          // New address: created on the list, already confirmed (the site did the double opt-in).
          const created = await call(fetchImpl, 'listmonk', {
            method: 'POST',
            url: `${api}/subscribers`,
            headers,
            body: {
              email: contact.email,
              name: contact.email.split('@')[0],
              status: 'enabled',
              lists: [config.listId],
              preconfirm_subscriptions: true,
              attribs: contact.locale ? { locale: contact.locale } : {},
            },
            accept: [409],
          });
          const id = asRecord(asRecord(created.json).data).id;
          if (created.status !== 409 && id !== undefined) return { providerId: String(id) };
        }
        const id = await findId(contact.email, known);
        if (!id) throw new ProviderError('listmonk: the subscriber exists but could not be found', undefined, true);
        await lists([id], 'add');
        return { providerId: id };
      }
      const id = await findId(contact.email, contact.providerId);
      if (id) await lists([id], 'unsubscribe');
      return { providerId: id };
    },
    async remove({ email, providerId }) {
      const id = await findId(email, providerId);
      if (id) await call(fetchImpl, 'listmonk', { method: 'DELETE', url: `${api}/subscribers/${id}`, headers, accept: [404] });
    },
    parseWebhook: genericEvents,
  };
}

// ─── Mailchimp ────────────────────────────────────────────────────────────────

export const mailchimpHash = (email: string) => crypto.createHash('md5').update(email.toLowerCase()).digest('hex');

export function mailchimpProvider(config: NonNullable<NewsletterConfig['mailchimp']>, fetchImpl: Fetch = fetch): NewsletterProvider {
  const headers = { authorization: `Basic ${Buffer.from(`cms:${config.apiKey}`).toString('base64')}` };
  const memberUrl = (email: string) => `${config.baseUrl}/lists/${encodeURIComponent(config.listId)}/members/${mailchimpHash(email)}`;
  return {
    name: 'mailchimp',
    async sync(contact) {
      await call(fetchImpl, 'mailchimp', {
        method: 'PUT',
        url: memberUrl(contact.email),
        headers,
        body: {
          email_address: contact.email,
          status_if_new: contact.status,
          status: contact.status,
          ...(contact.locale && { language: contact.locale }),
        },
      });
      return { providerId: mailchimpHash(contact.email) };
    },
    async remove({ email }) {
      await call(fetchImpl, 'mailchimp', { method: 'POST', url: `${memberUrl(email)}/actions/delete-permanent`, headers, accept: [404] });
    },
    // Form-encoded: `type=unsubscribe&data[email]=…` (or `cleaned` for bounces).
    parseWebhook(body) {
      const record = asRecord(body);
      const email = emailOf(asRecord(record.data).email) ?? emailOf(record['data[email]']);
      const event = record.type === 'unsubscribe' ? 'unsubscribed' : record.type === 'cleaned' ? 'bounced' : null;
      return email && event ? [{ email, event }] : [];
    },
  };
}

// ─── Resend ───────────────────────────────────────────────────────────────────

export function resendProvider(config: NonNullable<NewsletterConfig['resend']>, fetchImpl: Fetch = fetch): NewsletterProvider {
  const headers = { authorization: `Bearer ${config.apiKey}` };
  const contacts = `${config.baseUrl}/audiences/${encodeURIComponent(config.audienceId)}/contacts`;
  const contactUrl = (email: string) => `${contacts}/${encodeURIComponent(email)}`;
  return {
    name: 'resend',
    async sync(contact) {
      const unsubscribed = contact.status !== 'subscribed';
      if (!unsubscribed && !contact.providerId) {
        const created = await call(fetchImpl, 'resend', {
          method: 'POST',
          url: contacts,
          headers,
          body: { email: contact.email, unsubscribed: false },
          accept: [409, 422],
        });
        const id = asRecord(created.json).id;
        if (created.status < 300 && id !== undefined) return { providerId: String(id) };
      }
      await call(fetchImpl, 'resend', { method: 'PATCH', url: contactUrl(contact.email), headers, body: { unsubscribed }, accept: unsubscribed ? [404] : [] });
      return { providerId: contact.providerId ?? null };
    },
    async remove({ email }) {
      await call(fetchImpl, 'resend', { method: 'DELETE', url: contactUrl(email), headers, accept: [404] });
    },
    parseWebhook(body) {
      const record = asRecord(body);
      const data = asRecord(record.data);
      const type = String(record.type ?? '');
      if (type === 'contact.updated' && data.unsubscribed === true) {
        const email = emailOf(data.email);
        return email ? [{ email, event: 'unsubscribed' }] : [];
      }
      if (type === 'email.bounced' || type === 'email.complained') {
        const to = Array.isArray(data.to) ? data.to : [data.to];
        return to.map(emailOf).filter((email): email is string => !!email).map((email) => ({ email, event: 'bounced' as const }));
      }
      return [];
    },
  };
}

/** The configured adapter, or null for `none`. */
export function createProvider(config: NewsletterConfig, fetchImpl: Fetch = fetch): NewsletterProvider | null {
  switch (config.provider) {
    case 'brevo':
      return brevoProvider(config.brevo!, fetchImpl);
    case 'listmonk':
      return listmonkProvider(config.listmonk!, fetchImpl);
    case 'mailchimp':
      return mailchimpProvider(config.mailchimp!, fetchImpl);
    case 'resend':
      return resendProvider(config.resend!, fetchImpl);
    default:
      return null;
  }
}

/**
 * Seconds before retry number `attempt` (1-based): exponential from `base`,
 * capped at `max`, with up to 10% jitter so replicas do not retry in step.
 */
export function backoffSeconds(attempt: number, base: number, max: number, random = Math.random): number {
  const exact = Math.min(max, base * 2 ** Math.max(0, attempt - 1));
  return Math.round(exact * (1 + random() * 0.1));
}
