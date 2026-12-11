/**
 * Runs due schedules. Called by Strapi cron every minute (see ../server/index.ts)
 * on every replica, and once at boot to catch up on what was missed while
 * Strapi was down.
 *
 * Once only across replicas: a replica claims a job with one conditional
 * UPDATE (`... SET run_status = 'running' WHERE id = ? AND run_status = 'pending'`).
 * The database applies it to the row once, so only the replica whose update
 * changed a row runs the job. No lock table and no Redis; the same on SQLite
 * and Postgres.
 *
 * Publishing goes through the Document Service (`strapi.documents(uid).publish`),
 * like the Content Manager's Publish button: document middlewares, lifecycles
 * and the `entry.publish` / `entry.unpublish` webhooks all run.
 */
import { hostname } from 'node:os';
import { randomBytes } from 'node:crypto';

import { SCHEDULE_UID, type ScheduleAction } from '../shared/types';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Strapi = any;

export interface ScheduleRow {
  id: number;
  contentType: string;
  entryDocumentId: string;
  entryLocale: string | null;
  action: ScheduleAction;
  at: string | Date;
  runStatus: string;
  attempts: number | null;
  error?: string | null;
}

export interface RunResult {
  id: number;
  status: 'done' | 'failed';
  error?: string;
}

/** Identifies this process in `claimedBy`. */
export const RUNNER_ID = `${hostname()}:${process.pid}:${randomBytes(3).toString('hex')}`;

const MAX_ERROR_LENGTH = 2000;

/** A readable error, with the fields of a ValidationError ("title: required"). */
export function describeError(error: unknown): string {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const e = error as any;
  const message: string = e?.message ?? String(error);
  const details: Array<{ path?: string[]; message?: string }> = e?.details?.errors ?? [];
  const fields = details
    .filter((d) => d?.message)
    .map((d) => (d.path?.length ? `${d.path.join('.')}: ${d.message}` : d.message))
    .filter((line) => line !== message);
  const text = [e?.name && e.name !== 'Error' ? `${e.name}: ${message}` : message, ...fields].join('\n');
  return text.length > MAX_ERROR_LENGTH ? `${text.slice(0, MAX_ERROR_LENGTH - 1)}…` : text;
}

export const isLocalized = (strapi: Strapi, uid: string): boolean =>
  Boolean(strapi.contentTypes[uid]?.pluginOptions?.i18n?.localized) && Boolean(strapi.plugin('i18n'));

export default ({ strapi }: { strapi: Strapi }) => {
  const config = () => strapi.config.get(`plugin::publish-schedule`) as { batchSize: number; staleAfterMs: number; maxAttempts: number };
  const rows = () => strapi.db.query(SCHEDULE_UID);
  let ticking: Promise<RunResult[]> | null = null;

  /**
   * Jobs left `running` by a process that died (deploy, OOM) go back to
   * pending once, then fail: a publish that crashes Strapi is not retried forever.
   */
  async function recoverStale(now: Date) {
    const cutoff = new Date(now.getTime() - config().staleAfterMs);
    const { maxAttempts } = config();
    await rows().updateMany({
      where: { runStatus: 'running', claimedAt: { $lt: cutoff }, attempts: { $gte: maxAttempts } },
      data: { runStatus: 'failed', finishedAt: now, error: `Stopped while running (${maxAttempts} attempts): the Strapi process running it ended. Schedule it again or publish by hand.` },
    });
    await rows().updateMany({
      where: { runStatus: 'running', claimedAt: { $lt: cutoff }, attempts: { $lt: maxAttempts } },
      data: { runStatus: 'pending', claimedAt: null, claimedBy: null },
    });
  }

  /** The atomic claim: true when this runner took the job. */
  async function claim(row: Pick<ScheduleRow, 'id' | 'attempts'>, now: Date, runner: string): Promise<boolean> {
    const { count } = await rows().updateMany({
      where: { id: row.id, runStatus: 'pending' },
      data: { runStatus: 'running', claimedAt: now, claimedBy: runner, attempts: (row.attempts ?? 0) + 1 },
    });
    return count === 1;
  }

  /** Publishes or unpublishes through the Document Service; records the outcome. */
  async function execute(row: ScheduleRow): Promise<RunResult> {
    const uid = row.contentType;
    try {
      if (!strapi.contentTypes[uid]?.options?.draftAndPublish) {
        throw new Error(`${uid} is not a content type with draft and publish.`);
      }
      const locale = isLocalized(strapi, uid) ? row.entryLocale : undefined;
      const params = { documentId: row.entryDocumentId, ...(locale ? { locale } : {}) };
      const documents = strapi.documents(uid);
      if (row.action === 'publish') {
        const draft = await documents.findOne({ ...params, status: 'draft', fields: ['id'] });
        if (!draft) throw new Error(`The entry no longer exists${locale ? ` in ${locale}` : ''}.`);
        await documents.publish(params);
      } else {
        // Nothing published (already unpublished by hand): nothing to do.
        await documents.unpublish(params);
      }
      await rows().update({ where: { id: row.id }, data: { runStatus: 'done', finishedAt: new Date(), error: null } });
      strapi.log.info(`[publish-schedule] ${row.action} ${uid} ${row.entryDocumentId}${locale ? ` (${locale})` : ''}: done`);
      return { id: row.id, status: 'done' };
    } catch (error) {
      const message = describeError(error);
      await rows().update({ where: { id: row.id }, data: { runStatus: 'failed', finishedAt: new Date(), error: message } });
      strapi.log.warn(`[publish-schedule] ${row.action} ${uid} ${row.entryDocumentId}${row.entryLocale ? ` (${row.entryLocale})` : ''} failed: ${message}`);
      return { id: row.id, status: 'failed', error: message };
    }
  }

  async function runDue(now: Date, runner: string): Promise<RunResult[]> {
    await recoverStale(now);
    // Oldest first: a publish and an unpublish both missed run in their order.
    const due: ScheduleRow[] = await rows().findMany({
      where: { runStatus: 'pending', at: { $lte: now } },
      orderBy: [{ at: 'asc' }, { id: 'asc' }],
      limit: config().batchSize,
    });
    const results: RunResult[] = [];
    for (const row of due) {
      if (!(await claim(row, now, runner))) continue; // another replica has it
      results.push(await execute(row));
    }
    return results;
  }

  return {
    /**
     * Runs what is due at `now`. One tick at a time per process (a slow tick
     * is not overlapped by the next minute's). `runner` lets tests act as
     * another replica.
     */
    async tick({ now = new Date(), runner = RUNNER_ID }: { now?: Date; runner?: string } = {}): Promise<RunResult[]> {
      if (ticking) return ticking.then(() => []);
      ticking = runDue(now, runner).finally(() => {
        ticking = null;
      });
      return ticking;
    },

    /** Without the per-process guard: tests race two runners (replicas) on the same rows. */
    runDue,
    claim,
    execute,
  };
};
