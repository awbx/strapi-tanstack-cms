/**
 * The example workflow's personal data, for the app's privacy service
 * (src/api/privacy: GET /auth/me/export, DELETE /auth/me, the admin's
 * requests by email): requests the person filed or is the contact of, and
 * the comments they wrote.
 *
 * Erasure anonymizes instead of deleting: the request stays in the team's
 * history (status, dates, items, staff notes) without the submitter or the
 * contact's name, email and phone; comments lose their author. Watcher links
 * go with the account.
 */
import { COMMENT_UID, REQUEST_UID } from '../content-types';

interface Subject {
  emails: string[];
  phones: string[];
  userId: number | null;
}

const iso = (value: unknown) => (value instanceof Date ? value.toISOString() : (value ?? null));

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export default ({ strapi }: { strapi: any }) => {
  const requests = () => strapi.db.query(REQUEST_UID);
  const comments = () => strapi.db.query(COMMENT_UID);

  /** Requests filed by the user, or naming one of the subject's addresses or numbers as contact. */
  const requestFilter = (subject: Subject) => {
    const or: Record<string, unknown>[] = [];
    if (subject.userId) or.push({ submitter: { id: subject.userId } });
    for (const email of subject.emails) or.push({ contactEmail: { $eqi: email } });
    if (subject.phones.length) or.push({ contactPhone: { $in: subject.phones } });
    return or.length ? { $or: or } : null;
  };

  const source = {
    name: 'workflowRequests',
    order: 30,

    async export(subject: Subject) {
      const where = requestFilter(subject);
      const rows = where
        ? await requests().findMany({
            where,
            orderBy: { createdAt: 'asc' },
            populate: { location: { select: ['name'] }, items: { populate: { equipment: { select: ['name'] } } } },
          })
        : [];
      const written = subject.userId
        ? await comments().findMany({
            where: { author: { id: subject.userId } },
            orderBy: { createdAt: 'asc' },
            populate: { request: { select: ['title'] } },
          })
        : [];
      if (!rows.length && !written.length) return null;
      return {
        requests: rows.map((row: Record<string, any>) => ({ // eslint-disable-line @typescript-eslint/no-explicit-any
          kind: row.kind,
          title: row.title ?? null,
          description: row.description ?? null,
          neededOn: row.neededOn ?? null,
          location: row.location?.name ?? null,
          items: (row.items ?? []).map((item: Record<string, any>) => ({ // eslint-disable-line @typescript-eslint/no-explicit-any
            equipment: item.equipment?.name ?? null,
            quantity: item.quantity,
            note: item.note ?? null,
          })),
          contactName: row.contactName ?? null,
          contactEmail: row.contactEmail ?? null,
          contactPhone: row.contactPhone ?? null,
          status: row.requestStatus,
          history: row.history ?? [],
          lastNote: row.lastNote ?? null,
          createdAt: iso(row.createdAt),
          updatedAt: iso(row.updatedAt),
        })),
        comments: written.map((row: Record<string, any>) => ({ // eslint-disable-line @typescript-eslint/no-explicit-any
          request: row.request?.title ?? null,
          body: row.body,
          createdAt: iso(row.createdAt),
        })),
      };
    },

    async erase(subject: Subject) {
      let anonymized = 0;
      const where = requestFilter(subject);
      if (where) {
        const rows = await requests().findMany({ where, select: ['id'] });
        for (const row of rows) {
          await requests().update({
            where: { id: row.id },
            data: { submitter: null, contactName: null, contactEmail: null, contactPhone: null },
          });
        }
        anonymized += rows.length;
      }
      if (subject.userId) {
        const written = await comments().findMany({ where: { author: { id: subject.userId } }, select: ['id'] });
        for (const row of written) await comments().update({ where: { id: row.id }, data: { author: null } });
        anonymized += written.length;
      }
      return { anonymized };
    },
  };

  return { sources: () => [source] };
};
