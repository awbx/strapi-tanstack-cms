/**
 * What the admin and the server exchange (`/publish-schedule/...` admin
 * routes). Times are ISO 8601 strings in UTC; the admin shows them in the
 * browser's time zone.
 */

export const PLUGIN_ID = 'publish-schedule';

export const SCHEDULE_UID = `plugin::${PLUGIN_ID}.schedule`;

export type ScheduleAction = 'publish' | 'unpublish';

/**
 * pending: waits for its time. running: claimed by one Strapi process.
 * done / failed: ran (failed keeps the error, and is not retried).
 * cancelled: removed by an editor, replaced by a newer time, or its entry was deleted.
 */
export type ScheduleStatus = 'pending' | 'running' | 'done' | 'failed' | 'cancelled';

export interface ScheduleItem {
  id: number;
  contentType: string;
  documentId: string;
  locale: string | null;
  action: ScheduleAction;
  at: string;
  status: ScheduleStatus;
  error: string | null;
  scheduledBy: string | null;
  finishedAt: string | null;
}

/** GET /publish-schedule/entry: one entry's schedules in one locale. */
export interface EntrySchedules {
  /** The user may publish this entry (in this locale), so may schedule it. */
  canSchedule: boolean;
  pending: ScheduleItem[];
  /** The last few that ran, failed or were cancelled, newest first. */
  history: ScheduleItem[];
}

/** GET /publish-schedule/upcoming: what runs in the next days, plus recent failures. */
export interface UpcomingSchedules {
  days: number;
  upcoming: Array<ScheduleItem & { title: string | null; typeLabel: string; url: string }>;
  failed: Array<ScheduleItem & { title: string | null; typeLabel: string; url: string }>;
}

export interface CreateScheduleBody {
  contentType: string;
  documentId: string;
  locale?: string | null;
  action: ScheduleAction;
  /** ISO 8601 with an offset or `Z`. */
  at: string;
}
