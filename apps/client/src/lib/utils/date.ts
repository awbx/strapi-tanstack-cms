/*
 * Dates rendered on the server and hydrated in the browser must read the same
 * in both, so they use a fixed locale and time zone, never the runtime's
 * defaults: the server's and the visitor's differ, which is a hydration
 * mismatch (React error #418) and a full client re-render.
 */
const LOCALE = 'en-US'
const TIME_ZONE = 'UTC'

/** A date (e.g. "Mar 15, 2026"). */
export function formatDate(value: string | number | Date, dateStyle: 'medium' | 'long' = 'medium') {
  return new Intl.DateTimeFormat(LOCALE, { dateStyle, timeZone: TIME_ZONE }).format(new Date(value))
}

/** A date and time, with its time zone (e.g. "March 15, 2026 at 9:00 AM UTC"). */
export function formatDateTime(value: string | number | Date) {
  return `${new Intl.DateTimeFormat(LOCALE, { dateStyle: 'long', timeStyle: 'short', timeZone: TIME_ZONE }).format(new Date(value))} ${TIME_ZONE}`
}
