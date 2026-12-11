/**
 * Form submissions as a source of the app's personal data requests
 * (src/api/privacy: GET /auth/me/export, DELETE /auth/me, the admin's
 * requests by email): submissions the person sent signed in, or whose
 * submitter email is one of theirs, with the names of their files (password
 * answers left out: they are stored hashed).
 *
 * Erasure deletes those submissions, their files (bytes included) and their
 * webhook deliveries: answers are the person's own words, there is nothing
 * left to keep once they are gone.
 */
import { SUBMISSION_UID } from '../../shared/constants';
import { withoutPasswords } from '../rules';
import { getService, type Strapi } from '../utils';

interface Subject {
  emails: string[];
  phones: string[];
  userId: number | null;
}

const iso = (value: unknown) => (value instanceof Date ? value.toISOString() : (value ?? null));

export default ({ strapi }: { strapi: Strapi }) => {
  const submissions = () => strapi.db.query(SUBMISSION_UID);

  const whereOf = (subject: Subject) => {
    const or: Record<string, unknown>[] = [];
    if (subject.userId) or.push({ user: { id: subject.userId } });
    for (const email of subject.emails) or.push({ email: { $eqi: email } });
    return or.length ? { $or: or } : null;
  };

  const source = {
    name: 'formSubmissions',
    order: 40,

    async export(subject: Subject) {
      const where = whereOf(subject);
      if (!where) return null;
      const rows = await submissions().findMany({ where, orderBy: { createdAt: 'asc' }, populate: { form: { select: ['id', 'name', 'slug'] } }, limit: 10_000 });
      if (!rows.length) return null;
      const out = [];
      for (const row of rows) {
        const files = await getService('files').forSubmission(row.id);
        // Password answers (stored hashed) are left out.
        const definition = row.form && row.version ? await getService('forms').published({ id: row.form.id, version: row.version }).catch(() => null) : null;
        out.push({
          form: row.form ? { name: row.form.name, slug: row.form.slug } : null,
          version: row.version,
          answers: withoutPasswords(definition, row.answers),
          files: files.map((file: { name: string; mime: string; size: number }) => ({ name: file.name, type: file.mime, size: file.size })),
          language: row.language ?? null,
          sourcePage: row.sourcePage ?? null,
          status: row.submissionStatus,
          createdAt: iso(row.createdAt),
        });
      }
      return out;
    },

    async erase(subject: Subject) {
      const where = whereOf(subject);
      if (!where) return { deleted: 0 };
      const rows = await submissions().findMany({ where, select: ['id'], populate: { form: { select: ['id'] } }, limit: 100_000 });
      const byForm = new Map<number | null, number[]>();
      for (const row of rows) {
        const formId = row.form?.id ?? null;
        byForm.set(formId, [...(byForm.get(formId) ?? []), row.id]);
      }
      let deleted = 0;
      for (const [formId, ids] of byForm) deleted += await getService('inbox').deleteRows(formId, ids);
      return { deleted };
    },
  };

  return { sources: () => [source] };
};
