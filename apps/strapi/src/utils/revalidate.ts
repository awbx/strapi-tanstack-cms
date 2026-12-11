/**
 * Purge on publish: when public content changes, Strapi calls the client's
 * POST /api/revalidate (Bearer REVALIDATE_SECRET), which drops its page and
 * Strapi read caches (apps/client/src/lib/cache). README "Caching".
 *
 * - Content types (`api::*`, but not the write-only inboxes): publish,
 *   unpublish and delete; create and update too for types without
 *   draft & publish (global, category), whose writes are live at once.
 *   Saving a draft changes nothing public and purges nothing.
 * - A shared section (shared-sections.ts) changes every page that places
 *   it: the purge is the same (everything), and its reason lists them.
 * - The navigation plugin's menus and items: any write (it saves items with
 *   the query engine, so these are database lifecycles).
 * - A published form of the form builder (src/plugins/forms): the plugin
 *   emits `cms.revalidate` when it is published, closed, changed or
 *   deleted, or fills up (its page and the pages embedding it change).
 *
 * The call is made once the write is committed (a page rendered before the
 * commit would put the old content back), and the document action waits for
 * it, so when the admin says "Published" the site already shows it. Calls
 * are coalesced: at most one in flight and one queued, whatever the number
 * of writes (bulk publish, imports). Failures only log a warning; the
 * client's short TTL is the backstop. Nothing is sent while Strapi boots
 * (the seed): one purge once it is up instead.
 *
 * With CLIENT_REVALIDATE_FANOUT=true the URL's host is resolved and every
 * address is called: each client replica behind Docker's DNS or a
 * Kubernetes headless Service. Off, one replica (whichever the Service
 * picks) is purged.
 */
import { lookup as dnsLookup } from 'node:dns/promises';
import { isIP } from 'node:net';

export interface RevalidateConfig {
  url?: string;
  secret?: string;
  fanout?: boolean;
  timeoutMs?: number;
}

type Lookup = (hostname: string) => Promise<{ address: string; family: number }[]>;
type Log = { info: (message: string) => void; warn: (message: string) => void };

export function revalidateConfigFromEnv(env: NodeJS.ProcessEnv = process.env): RevalidateConfig {
  return {
    url: env.CLIENT_REVALIDATE_URL?.trim() || undefined,
    secret: env.REVALIDATE_SECRET?.trim() || undefined,
    fanout: ['1', 'true', 'yes'].includes((env.CLIENT_REVALIDATE_FANOUT ?? '').trim().toLowerCase()),
    timeoutMs: Number(env.CLIENT_REVALIDATE_TIMEOUT_MS) > 0 ? Number(env.CLIENT_REVALIDATE_TIMEOUT_MS) : 3000,
  };
}

/*
 * Write-only inboxes: what visitors send, never shown on the site. The form
 * builder's types (plugin::forms.*) are not `api::` types, so never purged
 * by a document action either: its submissions, files and versions are
 * private, and a published form purges through the `cms.revalidate` event
 * (startRevalidation).
 */
const NOT_PUBLIC = new Set([
  'api::contact-message.contact-message',
  'api::lead-form-submission.lead-form-submission',
  'api::newsletter-subscriber.newsletter-subscriber',
  'plugin::forms.form-version',
  'plugin::forms.form-submission',
  'plugin::forms.form-file',
  'plugin::forms.webhook-delivery',
  'plugin::forms.form-start',
  'plugin::forms.form-throttle',
  'plugin::forms.form-schedule',
]);

/** Event a plugin emits on Strapi's event hub to purge the client (`{ uid, action }`): the forms plugin, when a published form changes. */
export const REVALIDATE_EVENT = 'cms.revalidate';
const ALWAYS = new Set(['publish', 'unpublish', 'delete']);
const LIVE_WRITES = new Set(['create', 'update', 'clone']);

/** Whether a document action changes what visitors see. */
export function changesPublicContent(uid: string, action: string, draftAndPublish: boolean): boolean {
  if (!uid.startsWith('api::') || NOT_PUBLIC.has(uid)) return false;
  if (ALWAYS.has(action)) return true;
  return !draftAndPublish && LIVE_WRITES.has(action);
}

/** The URLs to call: the configured one, or one per address of its host (fan-out). */
export async function revalidateTargets(url: string, fanout: boolean, lookup: Lookup = (host) => dnsLookup(host, { all: true })): Promise<string[]> {
  const parsed = new URL(url);
  const hostname = parsed.hostname.replace(/^\[|\]$/g, '');
  if (!fanout || isIP(hostname)) return [url];
  const addresses = [...new Set((await lookup(hostname)).map(({ address }) => address))];
  if (addresses.length === 0) return [url];
  return addresses.map((address) => {
    const target = new URL(url);
    target.hostname = isIP(address) === 6 ? `[${address}]` : address;
    return target.toString();
  });
}

/** A document, in one locale. */
export interface DocumentReference {
  uid: string;
  documentId: string;
  locale: string | null;
}

export interface PurgeReason {
  uid: string;
  action: string;
  /** A shared section: the documents that place it (their pages change with it). */
  referencedBy?: DocumentReference[];
}

export function createRevalidator({
  url,
  secret,
  fanout = false,
  timeoutMs = 3000,
  fetchImpl = fetch,
  lookup,
  log = console,
}: RevalidateConfig & { fetchImpl?: typeof fetch; lookup?: Lookup; log?: Log }) {
  let running: Promise<void> | null = null;
  let queued: Promise<void> | null = null;
  let latest: PurgeReason | undefined;
  let ready = false;
  let missed = false;

  async function send(): Promise<void> {
    const reason = latest;
    let targets: string[];
    try {
      targets = await revalidateTargets(url!, fanout, lookup);
    } catch (error) {
      log.warn(`[revalidate] cannot resolve ${url}: ${error instanceof Error ? error.message : error}`);
      return;
    }
    await Promise.all(
      targets.map(async (target) => {
        try {
          const response = await fetchImpl(target, {
            method: 'POST',
            headers: { authorization: `Bearer ${secret}`, 'content-type': 'application/json' },
            body: JSON.stringify(reason ?? {}),
            signal: AbortSignal.timeout(timeoutMs),
          });
          await response.body?.cancel();
          if (!response.ok) log.warn(`[revalidate] ${target} answered ${response.status}`);
        } catch (error) {
          log.warn(`[revalidate] ${target} failed: ${error instanceof Error ? error.message : error}`);
        }
      }),
    );
  }

  function start(): Promise<void> {
    running = send().finally(() => {
      running = null;
    });
    return running;
  }

  return {
    enabled: Boolean(url && secret),
    /** Purges the client; resolves once a purge that started after this call is done. */
    trigger(reason: PurgeReason): Promise<void> {
      if (!url || !secret) return Promise.resolve();
      latest = reason;
      if (!ready) {
        missed = true;
        return Promise.resolve();
      }
      if (!running) return start();
      queued ??= running.then(() => {
        queued = null;
        return start();
      });
      return queued;
    },
    /** Strapi is up: purges once if anything changed while it booted. */
    ready(): Promise<void> {
      ready = true;
      if (!missed || !url || !secret) return Promise.resolve();
      missed = false;
      return start();
    },
  };
}

export type Revalidator = ReturnType<typeof createRevalidator>;

/* After the current transaction commits, or now outside one. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
async function afterCommit(strapi: any, run: () => Promise<void>) {
  if (strapi.db?.inTransaction?.()) {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    await strapi.db.transaction(({ onCommit }: any) => onCommit(() => run()));
    return;
  }
  await run();
}

const NAVIGATION_MODELS = ['plugin::navigation.navigation', 'plugin::navigation.navigation-item', 'plugin::navigation.navigations-items-related'];
const LIFECYCLE_EVENTS = ['afterCreate', 'afterCreateMany', 'afterUpdate', 'afterUpdateMany', 'afterDelete', 'afterDeleteMany'];

/**
 * The documents whose pages change with document `documentId` of `uid` (a
 * shared section's: the pages that place it), or undefined for none.
 */
export type ReferencedBy = (uid: string, documentId: string) => Promise<DocumentReference[] | undefined>;

/** register(): the Document Service middleware. Returns the revalidator for bootstrap(). */
export function registerRevalidation(
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  strapi: any,
  config: RevalidateConfig = revalidateConfigFromEnv(),
  { referencedBy: referencesOf }: { referencedBy?: ReferencedBy } = {},
): Revalidator {
  const revalidator = createRevalidator({ ...config, log: strapi.log });
  if (!revalidator.enabled) return revalidator;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  strapi.documents.use(async (context: any, next: () => Promise<unknown>) => {
    const draftAndPublish = Boolean(context.contentType?.options?.draftAndPublish);
    const changes = changesPublicContent(context.uid, context.action, draftAndPublish);
    // Found before the action (a delete takes the links with it), sent with the reason.
    const referencedBy =
      changes && referencesOf && context.params?.documentId
        ? await referencesOf(context.uid, context.params.documentId).catch(() => undefined)
        : undefined;
    const result = await next();
    if (changes) {
      const reason: PurgeReason = { uid: context.uid, action: context.action, ...(referencedBy && { referencedBy: referencedBy.slice(0, 100) }) };
      await afterCommit(strapi, () => revalidator.trigger(reason));
    }
    return result;
  });
  return revalidator;
}

/** bootstrap(), once the app is up: navigation writes, and the purge missed while booting. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export async function startRevalidation(strapi: any, revalidator: Revalidator) {
  if (!revalidator.enabled) {
    strapi.log.info('[revalidate] CLIENT_REVALIDATE_URL or REVALIDATE_SECRET not set: the client cache is not purged on publish');
    return;
  }
  const subscriber: Record<string, (event: { model: { uid: string }; action: string }) => void> = {};
  for (const name of LIFECYCLE_EVENTS) {
    subscriber[name] = (event) => {
      void afterCommit(strapi, () => revalidator.trigger({ uid: event.model.uid, action: event.action }));
    };
  }
  strapi.db.lifecycles.subscribe({ models: NAVIGATION_MODELS, ...subscriber });
  // Plugins whose public data is not a document (forms: their pages, and every page embedding them).
  strapi.eventHub.on(REVALIDATE_EVENT, (reason: Partial<PurgeReason> | undefined) => {
    if (!reason?.uid || NOT_PUBLIC.has(reason.uid)) return;
    void afterCommit(strapi, () => revalidator.trigger({ uid: reason.uid!, action: String(reason.action ?? 'update') }));
  });
  await revalidator.ready();
}
