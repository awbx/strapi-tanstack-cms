import { PLUGIN_ID } from '../../shared/types';

export const BASE = `/${PLUGIN_ID}`;

/** The message of a failed admin request (Strapi's `{ error: { message } }`), else a generic one. */
export function errorMessage(error: unknown): string {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const e = error as any;
  return e?.response?.data?.error?.message ?? e?.message ?? 'Something went wrong.';
}

/** The browser's time zone and its current offset, e.g. "Africa/Casablanca (GMT+1)". */
export function timeZoneLabel(): string {
  const zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
  const offset = new Intl.DateTimeFormat('en-US', { timeZoneName: 'shortOffset' })
    .formatToParts(new Date())
    .find((p) => p.type === 'timeZoneName')?.value;
  return offset ? `${zone} (${offset})` : zone;
}

const dateTime = new Intl.DateTimeFormat(undefined, { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });

/** An ISO time shown in the browser's time zone. */
export const formatTime = (iso: string) => dateTime.format(new Date(iso));

/** "in 3 h", "in 2 days", "5 min ago". */
export function relative(iso: string, now = Date.now()): string {
  const minutes = Math.round((Date.parse(iso) - now) / 60_000);
  const rtf = new Intl.RelativeTimeFormat(undefined, { numeric: 'auto', style: 'short' });
  if (Math.abs(minutes) < 60) return rtf.format(minutes, 'minute');
  const hours = Math.round(minutes / 60);
  if (Math.abs(hours) < 48) return rtf.format(hours, 'hour');
  return rtf.format(Math.round(hours / 24), 'day');
}
