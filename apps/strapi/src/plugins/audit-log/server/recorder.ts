/**
 * Writes audit rows. Who acted comes from the request (Strapi's request
 * context): the admin user, the API token, the site user, or "system" when
 * there is no request (cron, scheduled publishing, scripts).
 *
 * Never in the way of the action it logs:
 * - an action inside a database transaction (bulk publish and delete in the
 *   Content Manager run in one) is written once that transaction commits,
 *   and not at all if it rolls back;
 * - rows are queued and written together after the current tick, outside
 *   the transaction, so a failed audit write cannot abort it (on Postgres a
 *   failed statement poisons the whole transaction);
 * - a failed write is logged as a warning and dropped.
 */
import { AUDIT_LOG_UID, type ActorType } from '../shared/types';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Strapi = any;

export interface AuditConfig {
  /** false: nothing is recorded (SKIP_AUDIT=1). The admin page still lists older rows. */
  enabled: boolean;
  /** Rows older than this are deleted by the daily purge. 0 keeps them forever. */
  retentionDays: number;
  /** Cron rule of the purge (Strapi cron, `server.cron.enabled`). */
  purgeRule: string;
  /**
   * Inboxes the public writes to (form submissions, sign-ups, consent
   * proofs): only actions by admins and API tokens on them are recorded,
   * and without the entry's title (it may be a name or an email).
   */
  privateTypes: string[];
  /** Content types never recorded. */
  exclude: string[];
}

export interface Actor {
  type: ActorType;
  id: string | null;
  label: string;
  ip: string | null;
}

export interface AuditRow {
  at: Date;
  action: string;
  actorType: ActorType;
  actorId: string | null;
  actorLabel: string;
  contentType: string | null;
  entryRef: string | null;
  entryLocale: string | null;
  label: string | null;
  changedFields: string[] | null;
  ip: string | null;
}

/** Rows per INSERT. */
const CHUNK = 100;
/** Rows kept waiting at most (a database that is down must not fill the memory). */
const MAX_QUEUE = 10_000;
const MAX_TEXT = 255;

const clip = (value: unknown): string | null => {
  if (value === null || value === undefined || value === '') return null;
  const text = typeof value === 'string' ? value : String(value);
  return text.length > MAX_TEXT ? `${text.slice(0, MAX_TEXT - 1)}…` : text;
};

/** "Ada Admin (ada@example.com)", or the email alone. */
export function adminLabel(user: { firstname?: string | null; lastname?: string | null; username?: string | null; email?: string | null } | null | undefined): string {
  if (!user) return 'unknown admin';
  const name = [user.firstname, user.lastname].filter(Boolean).join(' ') || user.username || '';
  if (name && user.email) return `${name} (${user.email})`;
  return name || user.email || 'unknown admin';
}

export const SYSTEM: Actor = { type: 'system', id: null, label: 'system', ip: null };

export default ({ strapi }: { strapi: Strapi }) => {
  const config = () => strapi.config.get('plugin::audit-log') as AuditConfig;
  let queue: AuditRow[] = [];
  let writing: Promise<void> | null = null;
  let scheduled = false;

  async function write(rows: AuditRow[]) {
    for (let i = 0; i < rows.length; i += CHUNK) {
      const chunk = rows.slice(i, i + CHUNK);
      try {
        await strapi.db.query(AUDIT_LOG_UID).createMany({ data: chunk });
      } catch (error) {
        strapi.log.warn(`[audit-log] ${chunk.length} row(s) not written: ${(error as Error).message}`);
      }
    }
  }

  /** Writes what is queued, and waits for a write in progress. */
  async function flush(): Promise<void> {
    while (queue.length || writing) {
      if (writing) {
        await writing;
        continue;
      }
      const batch = queue;
      queue = [];
      writing = write(batch).finally(() => {
        writing = null;
      });
      await writing;
    }
  }

  function enqueue(row: AuditRow) {
    if (queue.length >= MAX_QUEUE) {
      queue.shift();
      strapi.log.warn('[audit-log] too many rows waiting: the oldest was dropped.');
    }
    queue.push(row);
    if (scheduled) return;
    scheduled = true;
    setImmediate(() => {
      scheduled = false;
      flush().catch((error) => strapi.log.warn(`[audit-log] flush failed: ${(error as Error).message}`));
    });
  }

  return {
    config,
    flush,

    /** Who is acting now, from the current request (none: system). */
    actor(): Actor {
      const ctx = strapi.requestContext?.get?.();
      if (!ctx) return SYSTEM;
      const ip: string | null = ctx.request?.ip ?? null;
      const auth = ctx.state?.auth;
      const strategy: string | undefined = auth?.strategy?.name;
      const user = ctx.state?.user;
      if (strategy === 'admin' && user) return { type: 'admin', id: String(user.id), label: adminLabel(user), ip };
      if (strategy === 'api-token') {
        const token = auth.credentials ?? {};
        return { type: 'api-token', id: token.id != null ? String(token.id) : null, label: `api token ${token.name ?? '?'}`, ip };
      }
      // A site user: the id only (their email is personal data).
      if (user?.id != null) return { type: 'user', id: String(user.id), label: `user #${user.id}`, ip };
      return { type: 'public', id: null, label: 'public', ip };
    },

    /** Whether an action by this actor on this content type is recorded at all. */
    shouldRecord(uid: string | null, actor: Actor): boolean {
      const settings = config();
      if (!settings.enabled) return false;
      if (uid && (uid === AUDIT_LOG_UID || settings.exclude.includes(uid))) return false;
      // Before Strapi has loaded: the seed, migrations and default roles of a new database.
      if (actor.type === 'system' && !strapi.isLoaded) return false;
      if (uid && settings.privateTypes.includes(uid)) return actor.type === 'admin' || actor.type === 'api-token';
      return true;
    },

    isPrivate: (uid: string | null) => Boolean(uid && config().privateTypes.includes(uid)),

    /**
     * Queues one row. Inside a transaction: once it commits (dropped on
     * rollback). Never throws.
     */
    async record(entry: { action: string; actor: Actor; at?: Date; contentType?: string | null; entryId?: unknown; locale?: string | null; label?: unknown; changedFields?: string[] | null }) {
      try {
        const row: AuditRow = {
          at: entry.at ?? new Date(),
          action: entry.action,
          actorType: entry.actor.type,
          actorId: entry.actor.id,
          actorLabel: clip(entry.actor.label) ?? entry.actor.type,
          contentType: entry.contentType ?? null,
          entryRef: clip(entry.entryId),
          entryLocale: entry.locale ?? null,
          label: clip(entry.label),
          changedFields: entry.changedFields ?? null,
          ip: clip(entry.actor.ip),
        };
        if (strapi.db.inTransaction()) {
          // Nested: joins the open transaction; the callback runs after its commit.
          await strapi.db.transaction(async ({ onCommit }: { onCommit: (cb: () => void) => void }) => onCommit(() => enqueue(row)));
        } else {
          enqueue(row);
        }
      } catch (error) {
        strapi.log.warn(`[audit-log] not recorded (${entry.action} ${entry.contentType ?? ''}): ${(error as Error).message}`);
      }
    },
  };
};
