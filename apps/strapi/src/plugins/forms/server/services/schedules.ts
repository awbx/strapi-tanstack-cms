/**
 * Scheduled actions on a form (packages/forms/SPEC.md §12 "Schedules"):
 * publish a reviewed snapshot of the draft, close the form, or reopen it at
 * a given time.
 *
 * - Scheduling a publish validates the draft as `POST …/publish` does and
 *   stores a snapshot of it: what goes live is what was reviewed, whatever
 *   the draft becomes meanwhile (`draftChangedSince` tells). One pending
 *   publish per form: a new one replaces it. Close and open schedules add up.
 * - A job (Strapi cron every minute, `server.cron.enabled`; CRON_ENABLED=false
 *   stops it) runs what is due through the same service code as the manual
 *   actions (new version, site purge, audit log entry by "system" naming who
 *   scheduled it). Every replica runs the job; a conditional UPDATE
 *   (`… SET schedule_state = 'running' WHERE id = ? AND schedule_state = 'pending'`)
 *   lets one of them take each schedule, on Postgres and SQLite alike.
 * - A failed run is tried again 1, 5 and 15 minutes later (3 retries, 4 runs
 *   in all), then the schedule is `failed` with its error until someone
 *   dismisses it (DELETE) or the form is deleted.
 * - Times are stored in UTC.
 */
import { hostname } from 'node:os';
import { randomBytes } from 'node:crypto';

import { errors } from '@strapi/utils';
import { z } from 'zod';

import { ACTIONS, FORM_UID, SCHEDULE_ACTIONS, SCHEDULE_UID, type ScheduleAction } from '../../shared/constants';
import { canSeeForm, type AdminUser, type FormRow } from '../rules';
import { adminLabel, audit, getService, refuse, SYSTEM_ACTOR, type Strapi } from '../utils';
import { definitionHash } from './forms';

const DAY = 86_400_000;
const MINUTE = 60_000;
/** Furthest ahead a schedule may be set. */
export const MAX_AHEAD_MS = 365 * DAY;
/** Waits before the retries of a failed run: 3 retries, then `failed`. */
export const RETRY_DELAYS_MS = [1 * MINUTE, 5 * MINUTE, 15 * MINUTE];
export const MAX_RUNS = RETRY_DELAYS_MS.length + 1;
/** A run `running` longer than this was left by a process that died (deploy, OOM). */
const STALE_MS = 10 * MINUTE;
const BATCH = 25;
const MAX_ERROR = 2000;
/** Failed schedules shown per form (newest first). */
const FAILED_SHOWN = 10;

/** Identifies this process in `claimedBy`. */
export const RUNNER_ID = `${hostname()}:${process.pid}:${randomBytes(3).toString('hex')}`;

export const scheduleInputSchema = z.strictObject({
  publishAt: z.iso.datetime({ offset: true }),
  action: z.enum(SCHEDULE_ACTIONS).optional(),
});

export interface ScheduleRow {
  id: number;
  form?: { id: number } | null;
  action: ScheduleAction;
  publishAt: string | Date;
  definition?: unknown;
  snapshotHash?: string | null;
  scheduledById?: number | null;
  scheduledByName?: string | null;
  scheduleState: 'pending' | 'running' | 'done' | 'failed';
  attempts: number | null;
  lastError?: string | null;
  runAt: string | Date;
  finishedAt?: string | Date | null;
  createdAt: string | Date;
}

/** One pending schedule, as the admin routes answer it. */
export interface Schedule {
  id: string;
  action: ScheduleAction;
  publishAt: string;
  createdAt: string;
  createdBy: { id: number | null; name: string } | null;
  /** `publish`: the draft differs from the snapshot that will go live. Always false for close and open. */
  draftChangedSince: boolean;
}

/** One schedule that gave up after its retries. */
export interface FailedSchedule {
  id: string;
  action: ScheduleAction;
  publishAt: string;
  error: string;
  failedAt: string | null;
}

export interface RunResult {
  id: number;
  action: ScheduleAction;
  outcome: 'done' | 'retry' | 'failed';
  error?: string;
}

const iso = (value: string | Date) => new Date(value).toISOString();

/** A readable error, with the fields of a ValidationError ("definition.properties: …"). */
export function describeError(error: unknown): string {
  const e = error as { message?: string; details?: { errors?: Array<{ path?: string[]; message?: string }> } };
  const message = e?.message ?? String(error);
  const fields = (e?.details?.errors ?? []).filter((d) => d?.message).map((d) => (d.path?.length ? `${d.path.join('.')}: ${d.message}` : d.message!));
  const text = [message, ...fields.slice(0, 10)].join('\n');
  return text.length > MAX_ERROR ? `${text.slice(0, MAX_ERROR - 1)}…` : text;
}

export default ({ strapi }: { strapi: Strapi }) => {
  const rows = () => strapi.db.query(SCHEDULE_UID);
  const forms = () => getService('forms');
  let ticking: Promise<RunResult[]> | null = null;

  const toSchedule = (row: ScheduleRow, form: Pick<FormRow, 'definition'>): Schedule => ({
    id: String(row.id),
    action: row.action,
    publishAt: iso(row.publishAt),
    createdAt: iso(row.createdAt),
    createdBy: row.scheduledById || row.scheduledByName ? { id: row.scheduledById ?? null, name: row.scheduledByName ?? 'unknown admin' } : null,
    draftChangedSince: row.action === 'publish' && Boolean(row.snapshotHash) && definitionHash(form.definition) !== row.snapshotHash,
  });

  const toFailed = (row: ScheduleRow): FailedSchedule => ({
    id: String(row.id),
    action: row.action,
    publishAt: iso(row.publishAt),
    error: row.lastError ?? 'Failed',
    failedAt: row.finishedAt ? iso(row.finishedAt) : null,
  });

  /** 400 with a `publishAt` path. */
  const badTime = (code: string, message: string) =>
    new errors.ValidationError(message, { code, errors: [{ path: ['publishAt'], message, name: 'ValidationError' }] });

  /** The time of the action that brings the form to life (a pending publish), if any. */
  async function pendingPublishAt(formId: number): Promise<Date | null> {
    const row = await rows().findOne({ where: { form: { id: formId }, action: 'publish', scheduleState: { $in: ['pending', 'running'] } }, orderBy: { publishAt: 'asc' }, select: ['publishAt'] });
    return row ? new Date(row.publishAt) : null;
  }

  /** Every step of one run; throws what makes it fail. */
  async function perform(row: ScheduleRow, now: Date) {
    const form: FormRow | null = row.form ? await forms().get(row.form.id) : null;
    if (!form) throw new Error('The form no longer exists');
    const by = row.scheduledByName ?? 'unknown admin';
    if (row.action === 'publish') {
      const result = await forms().publish(form, null, { definition: row.definition, publishedBy: `system (scheduled by ${by})` });
      audit('publish', FORM_UID, form.id, `${form.name}: version ${result.version}, scheduled by ${by}`, undefined, SYSTEM_ACTOR);
      return;
    }
    if (!form.version) throw new Error('The form has never been published: publish it first');
    const data: Record<string, unknown> = {};
    if (row.action === 'close') {
      if (form.formStatus !== 'closed') data.formStatus = 'closed';
    } else {
      if (form.formStatus !== 'published') data.formStatus = 'published';
      // Reopening also lifts an opening date still ahead and a closing date already past.
      if (form.opensAt && new Date(form.opensAt) > now) data.opensAt = null;
      if (form.closesAt && new Date(form.closesAt) <= now) data.closesAt = null;
    }
    if (!Object.keys(data).length) return;
    await forms().update(form, data);
    audit('update', FORM_UID, form.id, `${form.name}: ${row.action === 'close' ? 'closed' : 'reopened'}, scheduled by ${by}`, Object.keys(data), SYSTEM_ACTOR);
  }

  /** Runs a claimed schedule and records the outcome (done, retry later, or failed). */
  async function execute(row: ScheduleRow, now: Date): Promise<RunResult> {
    try {
      await perform(row, now);
      await rows().update({ where: { id: row.id }, data: { scheduleState: 'done', finishedAt: new Date(), lastError: null } });
      strapi.log.info(`[forms] scheduled ${row.action} of form ${row.form?.id}: done`);
      return { id: row.id, action: row.action, outcome: 'done' };
    } catch (error) {
      const message = describeError(error);
      const runs = row.attempts ?? 1;
      if (runs >= MAX_RUNS) {
        await rows().update({ where: { id: row.id }, data: { scheduleState: 'failed', finishedAt: new Date(), lastError: message, claimedAt: null, claimedBy: null } });
        strapi.log.error(`[forms] scheduled ${row.action} of form ${row.form?.id} failed after ${runs} runs: ${message}`);
        audit('update', FORM_UID, row.form?.id ?? null, `scheduled ${row.action} failed: ${message.split('\n')[0]}`, ['schedule'], SYSTEM_ACTOR);
        return { id: row.id, action: row.action, outcome: 'failed', error: message };
      }
      const runAt = new Date(now.getTime() + RETRY_DELAYS_MS[runs - 1]);
      await rows().update({ where: { id: row.id }, data: { scheduleState: 'pending', runAt, lastError: message, claimedAt: null, claimedBy: null } });
      strapi.log.warn(`[forms] scheduled ${row.action} of form ${row.form?.id} failed (run ${runs} of ${MAX_RUNS}, next at ${runAt.toISOString()}): ${message}`);
      return { id: row.id, action: row.action, outcome: 'retry', error: message };
    }
  }

  /** Runs left `running` by a process that died count as failed runs. */
  async function recoverStale(now: Date) {
    const cutoff = new Date(now.getTime() - STALE_MS);
    const error = 'Stopped while running: the Strapi process running it ended';
    await rows().updateMany({
      where: { scheduleState: 'running', claimedAt: { $lt: cutoff }, attempts: { $gte: MAX_RUNS } },
      data: { scheduleState: 'failed', finishedAt: now, lastError: error, claimedAt: null, claimedBy: null },
    });
    await rows().updateMany({
      where: { scheduleState: 'running', claimedAt: { $lt: cutoff }, attempts: { $lt: MAX_RUNS } },
      data: { scheduleState: 'pending', runAt: now, lastError: error, claimedAt: null, claimedBy: null },
    });
  }

  /** The atomic claim: true when this runner took the schedule. */
  async function claim(row: Pick<ScheduleRow, 'id' | 'attempts'>, now: Date, runner: string): Promise<boolean> {
    const { count } = await rows().updateMany({
      where: { id: row.id, scheduleState: 'pending', runAt: { $lte: now } },
      data: { scheduleState: 'running', claimedAt: now, claimedBy: runner, attempts: (row.attempts ?? 0) + 1 },
    });
    return count === 1;
  }

  async function runDue(now: Date = new Date(), runner: string = RUNNER_ID): Promise<RunResult[]> {
    await recoverStale(now);
    const due: ScheduleRow[] = await rows().findMany({
      where: { scheduleState: 'pending', runAt: { $lte: now } },
      orderBy: [{ runAt: 'asc' }, { id: 'asc' }],
      populate: { form: { select: ['id'] } },
      limit: BATCH,
    });
    const results: RunResult[] = [];
    for (const row of due) {
      if (!(await claim(row, now, runner))) continue; // another replica has it
      results.push(await execute({ ...row, attempts: (row.attempts ?? 0) + 1 }, now));
    }
    return results;
  }

  const service = {
    /** A form's pending schedules (soonest first) and the ones that failed (newest first). */
    async forForm(form: FormRow): Promise<{ schedules: Schedule[]; failedSchedules: FailedSchedule[] }> {
      const pending: ScheduleRow[] = await rows().findMany({
        where: { form: { id: form.id }, scheduleState: { $in: ['pending', 'running'] } },
        orderBy: [{ publishAt: 'asc' }, { id: 'asc' }],
      });
      const failed: ScheduleRow[] = await rows().findMany({
        where: { form: { id: form.id }, scheduleState: 'failed' },
        orderBy: [{ finishedAt: 'desc' }, { id: 'desc' }],
        limit: FAILED_SHOWN,
      });
      return { schedules: pending.map((row) => toSchedule(row, form)), failedSchedules: failed.map(toFailed) };
    },

    /** The next pending schedule of each form (the forms list). */
    async nextFor(formIds: number[]): Promise<Map<number, { action: ScheduleAction; publishAt: string }>> {
      const next = new Map<number, { action: ScheduleAction; publishAt: string }>();
      if (!formIds.length) return next;
      const pending: ScheduleRow[] = await rows().findMany({
        where: { form: { id: { $in: formIds } }, scheduleState: { $in: ['pending', 'running'] } },
        orderBy: [{ publishAt: 'asc' }, { id: 'asc' }],
        populate: { form: { select: ['id'] } },
        select: ['id', 'action', 'publishAt'],
      });
      for (const row of pending) {
        if (row.form && !next.has(row.form.id)) next.set(row.form.id, { action: row.action, publishAt: iso(row.publishAt) });
      }
      return next;
    },

    /**
     * Schedules an action. `publish` validates the draft (400 `DEFINITION`
     * as `POST …/publish`), snapshots it and replaces a pending publish;
     * `close` / `open` need a form that is published by then.
     */
    async create(form: FormRow, body: unknown, user?: { id?: number; firstname?: string | null; lastname?: string | null; email?: string | null } | null, now = new Date()) {
      const parsed = scheduleInputSchema.safeParse(body ?? {});
      if (!parsed.success) {
        throw new errors.ValidationError('Please check the schedule', {
          errors: parsed.error.issues.map((issue) => ({ path: issue.path.map(String), message: issue.message, name: 'ValidationError' })),
        });
      }
      const action: ScheduleAction = parsed.data.action ?? 'publish';
      const publishAt = new Date(parsed.data.publishAt);
      if (publishAt.getTime() <= now.getTime()) throw badTime('PAST', 'Pick a time in the future');
      if (publishAt.getTime() > now.getTime() + MAX_AHEAD_MS) throw badTime('TOO_FAR', 'Pick a time at most a year ahead');

      const scheduledByName = user ? adminLabel(user) : null;
      const base = { form: form.id, action, publishAt, runAt: publishAt, scheduleState: 'pending', attempts: 0, scheduledById: user?.id ?? null, scheduledByName };

      if (action === 'publish') {
        const definition = forms().checkDefinition(form.definition);
        await strapi.db.transaction(async () => {
          await rows().deleteMany({ where: { form: { id: form.id }, action: 'publish', scheduleState: 'pending' } });
          await rows().create({ data: { ...base, definition, snapshotHash: definitionHash(definition) } });
        });
      } else {
        if (!form.version) {
          const publishing = await pendingPublishAt(form.id);
          if (!publishing || publishing > publishAt) {
            throw new errors.ValidationError('Publish the form first (or schedule its publication before this time)', { code: 'NOT_PUBLISHED' });
          }
        }
        await rows().create({ data: base });
      }
      strapi.log.info(`[forms] ${action} of form ${form.id} scheduled for ${publishAt.toISOString()} by ${scheduledByName ?? 'unknown admin'}`);
      return service.forForm(form);
    },

    /** Cancels a pending schedule, or dismisses a failed one. 404 if it is not this form's; 409 while it runs. */
    async cancel(form: FormRow, scheduleId: unknown) {
      const id = Number(scheduleId);
      const row: ScheduleRow | null = Number.isInteger(id) && id > 0 ? await rows().findOne({ where: { id, form: { id: form.id } } }) : null;
      if (!row || row.scheduleState === 'done') throw new errors.NotFoundError('Schedule not found');
      const { count } = await rows().deleteMany({ where: { id, scheduleState: { $in: ['pending', 'failed'] } } });
      if (!count) throw refuse(409, 'RUNNING', 'This schedule is running now');
      return { row, ...(await service.forForm(form)) };
    },

    /**
     * The homepage widget of publish-schedule: pending schedules until
     * `until` and failures of the last 7 days, of the forms this admin may
     * see (null without a forms permission).
     */
    async upcoming(user: AdminUser, ability: { can: (action: string) => boolean } | null | undefined, until: Date, now = new Date()) {
      if (!ability || !(ability.can(ACTIONS.manage) || ability.can(ACTIONS.read))) return null;
      const populate = { form: { select: ['id', 'documentId', 'name', 'allowedRoles'] } };
      const pending: Array<ScheduleRow & { form: FormRow | null }> = await rows().findMany({
        where: { scheduleState: { $in: ['pending', 'running'] }, publishAt: { $lte: until } },
        orderBy: [{ publishAt: 'asc' }, { id: 'asc' }],
        populate,
        limit: 50,
      });
      const failed: Array<ScheduleRow & { form: FormRow | null }> = await rows().findMany({
        where: { scheduleState: 'failed', finishedAt: { $gte: new Date(now.getTime() - 7 * DAY) } },
        orderBy: [{ finishedAt: 'desc' }, { id: 'desc' }],
        populate,
        limit: 20,
      });
      const visible = (row: { form: FormRow | null }) => Boolean(row.form && canSeeForm(user, row.form));
      return { pending: pending.filter(visible), failed: failed.filter(visible) };
    },

    /**
     * Runs what is due at `now`, one run at a time per process (a slow run is
     * not overlapped by the next minute's). The cron calls it every minute.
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
  };

  return service;
};
