/**
 * Scheduled changes of a form (publish, close, reopen at a time): the
 * checks the schedule form makes before sending (the server checks again),
 * what the header shows, and dates in the admin's time zone. Plain data.
 */
import type { FormAdmin, Schedule, ScheduleAction, ScheduleLists } from '../api.ts';

/** The server refuses schedules further than this. */
export const MAX_SCHEDULE_DAYS = 365;

export type ScheduleProblem = 'missing' | 'past' | 'tooFar' | null;

/** Why a time cannot be scheduled (null when it can). */
export function scheduleProblem(at: Date | null | undefined, now: Date = new Date()): ScheduleProblem {
  if (!at || Number.isNaN(at.getTime())) return 'missing';
  if (at.getTime() <= now.getTime()) return 'past';
  if (at.getTime() - now.getTime() > MAX_SCHEDULE_DAYS * 24 * 3600 * 1000) return 'tooFar';
  return null;
}

/** Pending schedules, soonest first; unknown shapes are dropped (never trust a response). */
export function pendingSchedules(form: Pick<FormAdmin, 'schedules'> | null | undefined): Schedule[] {
  const list = Array.isArray(form?.schedules) ? form!.schedules! : [];
  return list
    .filter((item): item is Schedule => Boolean(item) && typeof item.publishAt === 'string' && !Number.isNaN(Date.parse(item.publishAt)) && ['publish', 'close', 'open'].includes(item.action))
    .sort((a, b) => Date.parse(a.publishAt) - Date.parse(b.publishAt));
}

export interface HeaderSchedule {
  next: Schedule | null;
  /** The scheduled publish was set before the draft's latest edits. */
  stale: boolean;
  failed: number;
  /** Actions already scheduled (one of each at most is offered). */
  scheduled: Set<ScheduleAction>;
}

/** What the form header shows about schedules. */
export function headerSchedule(form: Pick<FormAdmin, 'schedules' | 'failedSchedules'> | null | undefined): HeaderSchedule {
  const pending = pendingSchedules(form);
  const next = pending[0] ?? null;
  return {
    next,
    stale: pending.some((item) => item.action === 'publish' && item.draftChangedSince === true),
    failed: Array.isArray(form?.failedSchedules) ? form!.failedSchedules!.length : 0,
    scheduled: new Set(pending.map((item) => item.action)),
  };
}

/** The admin's time zone (shown next to scheduled times). */
export const adminTimeZone = (): string => {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
  } catch {
    return 'UTC';
  }
};

/** A scheduled time in the admin's language and time zone: "12 Dec 2026, 09:30 CET". */
export function formatScheduleTime(iso: string, adminLocale: string, timeZone: string = adminTimeZone()): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  try {
    return new Intl.DateTimeFormat(adminLocale, { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit', timeZone, timeZoneName: 'short' }).format(date);
  } catch {
    return date.toISOString();
  }
}

/** The lists of a schedule answer (`{ data: { schedules, failedSchedules } }`); anything else counts as empty. */
export function readScheduleLists(body: unknown): ScheduleLists {
  const data = ((body as { data?: unknown } | null | undefined)?.data ?? body) as Partial<ScheduleLists> | null | undefined;
  return { schedules: Array.isArray(data?.schedules) ? data!.schedules! : [], failedSchedules: Array.isArray(data?.failedSchedules) ? data!.failedSchedules! : [] };
}
