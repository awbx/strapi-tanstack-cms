/**
 * Small SQL helpers over Strapi's knex connection, for the aggregates the
 * query engine cannot express (GROUP BY, per-day buckets). Identifiers come
 * from Strapi's own metadata, never from a request.
 */
import type { DailySeries } from '../shared/types';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type Strapi = any;
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type Knex = any;

export const DAY_MS = 24 * 60 * 60 * 1000;
export const SERIES_DAYS = 30;

/** Start of the UTC day `days - 1` days ago: a window of `days` calendar days ending today. */
export function windowStart(days = SERIES_DAYS, now = new Date()): Date {
  const today = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate());
  return new Date(today - (days - 1) * DAY_MS);
}

const isoDay = (time: number) => new Date(time).toISOString().slice(0, 10);

/** Rows of `{ day: 'YYYY-MM-DD', n }` into one value per day of the window (missing days are 0). */
export function toSeries(rows: Array<{ day: string; n: number | string }>, days = SERIES_DAYS, now = new Date()): DailySeries {
  const start = windowStart(days, now).getTime();
  const index = new Map<string, number>();
  for (let i = 0; i < days; i += 1) index.set(isoDay(start + i * DAY_MS), i);
  const values = new Array<number>(days).fill(0);
  for (const row of rows) {
    const i = index.get(String(row.day));
    if (i !== undefined) values[i] += Number(row.n) || 0;
  }
  return { from: isoDay(start), values };
}

/** Adds series of the same window. */
export function sumSeries(series: DailySeries[], days = SERIES_DAYS, now = new Date()): DailySeries {
  const out = toSeries([], days, now);
  for (const s of series) s.values.forEach((v, i) => (out.values[i] += v));
  return out;
}

export function client(strapi: Strapi): 'sqlite' | 'postgres' | 'mysql' {
  const name = String(strapi.db.dialect.client ?? strapi.config.get('database.connection.client'));
  if (name.includes('sqlite')) return 'sqlite';
  if (name.includes('mysql')) return 'mysql';
  return 'postgres';
}

const SAFE = /^[A-Za-z_][A-Za-z0-9_]*$/;

function quote(strapi: Strapi, identifier: string) {
  if (!SAFE.test(identifier)) throw new Error(`Unexpected identifier ${identifier}`);
  return client(strapi) === 'mysql' ? `\`${identifier}\`` : `"${identifier}"`;
}

/**
 * The UTC day ('YYYY-MM-DD') of a datetime column. SQLite holds Strapi's
 * datetimes as epoch milliseconds (older rows may be ISO strings).
 */
export function dayOf(strapi: Strapi, column: string): string {
  const c = quote(strapi, column);
  switch (client(strapi)) {
    case 'sqlite':
      return `(CASE WHEN typeof(${c}) = 'integer' THEN strftime('%Y-%m-%d', ${c} / 1000, 'unixepoch') ELSE substr(${c}, 1, 10) END)`;
    case 'mysql':
      return `DATE_FORMAT(${c}, '%Y-%m-%d')`;
    default:
      return `to_char(${c}, 'YYYY-MM-DD')`;
  }
}

/**
 * Counts per day of `column` from a query builder (already filtered), over
 * the window: one `GROUP BY` returning at most `days` rows.
 */
export async function dailyCounts(strapi: Strapi, query: Knex, column: string, days = SERIES_DAYS): Promise<DailySeries> {
  const knex = strapi.db.connection;
  const day = dayOf(strapi, column);
  const rows = await query
    .clone()
    .where(column, '>=', windowStart(days))
    .select(knex.raw(`${day} as day`))
    .count({ n: '*' })
    .groupBy(knex.raw(day));
  return toSeries(rows, days);
}

/** `count(*)` of a query builder as a number. */
export async function countOf(query: Knex): Promise<number> {
  const row = await query.clone().count({ n: '*' }).first();
  return Number(row?.n) || 0;
}

/** A datetime value from the database (Date, epoch ms or string) as ISO. */
export function iso(value: unknown): string | null {
  if (value === null || value === undefined || value === '') return null;
  const date = value instanceof Date ? value : new Date(typeof value === 'string' && /^\d+$/.test(value) ? Number(value) : (value as string | number));
  return Number.isNaN(date.getTime()) ? null : date.toISOString();
}

/** Millisecond timestamp of a database datetime, for comparisons. */
export const time = (value: unknown) => {
  const s = iso(value);
  return s ? Date.parse(s) : NaN;
};
