/**
 * Started fills (POST .../start, one atomic increment per form and day) and
 * the statistics of a form: submissions per day, by status, starts and the
 * completion rate over the period.
 */
import { START_UID, SUBMISSION_STATUSES, SUBMISSION_UID } from '../../shared/constants';
import { completionRate, perDay, type FormRow } from '../rules';
import { columnOf, utcDay, type Strapi } from '../utils';

export default ({ strapi }: { strapi: Strapi }) => ({
  async countStart(formId: number, at = new Date()) {
    const day = utcDay(at);
    const { table, column } = columnOf(START_UID, 'count');
    const formColumn = columnOf(START_UID, 'formId').column;
    const dayColumn = columnOf(START_UID, 'day').column;
    const knex = strapi.db.connection;
    const bump = () => knex(table).where(formColumn, formId).andWhere(dayColumn, day).increment(column, 1);
    if (Number(await bump()) > 0) return;
    try {
      // First start of the day. Two replicas may both get here: the loser's row is merged below.
      await strapi.db.query(START_UID).create({ data: { formId, day, count: 1 } });
    } catch {
      await bump();
    }
  },

  async stats(form: FormRow, days = 30) {
    const span = Math.min(Math.max(1, Math.floor(days)), 366);
    const to = new Date();
    const from = new Date(Date.UTC(to.getUTCFullYear(), to.getUTCMonth(), to.getUTCDate() - (span - 1)));
    const submissions = strapi.db.query(SUBMISSION_UID);
    const rows: Array<{ createdAt: string | Date; submissionStatus: string }> = await submissions.findMany({
      where: { form: { id: form.id }, createdAt: { $gte: from } },
      select: ['createdAt', 'submissionStatus'],
      limit: 200_000,
    });
    const accepted = rows.filter((row) => row.submissionStatus !== 'spam');
    const byDay = new Map<string, number>();
    for (const row of accepted) {
      const day = new Date(row.createdAt).toISOString().slice(0, 10);
      byDay.set(day, (byDay.get(day) ?? 0) + 1);
    }
    const starts: Array<{ day: string; count: number }> = await strapi.db.query(START_UID).findMany({
      where: { formId: form.id, day: { $gte: utcDay(from) } },
      select: ['day', 'count'],
    });
    const startTotal = starts.reduce((sum, row) => sum + Number(row.count), 0);
    const byStatus: Record<string, number> = {};
    for (const status of SUBMISSION_STATUSES) {
      const count = await submissions.count({ where: { form: { id: form.id }, submissionStatus: status } });
      if (count) byStatus[status] = count;
    }
    const allTime = Object.entries(byStatus).reduce((sum, [status, count]) => (status === 'spam' ? sum : sum + count), 0);
    return {
      from: utcDay(from),
      to: utcDay(to),
      submissions: perDay([...byDay].map(([day, count]) => ({ day, count })), from, to),
      starts: perDay(starts.map((row) => ({ day: row.day, count: Number(row.count) })), from, to),
      totals: {
        submissions: accepted.length,
        spam: rows.length - accepted.length,
        starts: startTotal,
        completionRate: completionRate(startTotal, accepted.length),
        allTime,
        byStatus,
      },
    };
  },
});
