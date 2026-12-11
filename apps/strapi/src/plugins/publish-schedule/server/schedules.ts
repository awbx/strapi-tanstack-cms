/**
 * Editors' side: list, add and cancel schedules, with the Content Manager's
 * own permission check. Scheduling an entry needs the same right as the
 * Publish button: `plugin::content-manager.explorer.publish` on the content
 * type, with its conditions and locales (a role that may publish only `en`
 * cannot schedule the `fr` version).
 */
import { errors } from '@strapi/utils';

import { SCHEDULE_UID, type CreateScheduleBody, type EntrySchedules, type ScheduleItem, type UpcomingItem, type UpcomingSchedules } from '../shared/types';
import { isLocalized, type ScheduleRow } from './scheduler';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Strapi = any;
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Ability = any;

const READ = 'plugin::content-manager.explorer.read';
const DAY = 24 * 60 * 60 * 1000;
/** A time picked in the browser may be a few seconds old when it arrives. */
const PAST_TOLERANCE_MS = 60 * 1000;
const HISTORY_SIZE = 5;

type Row = ScheduleRow & { scheduledBy: string | null; finishedAt: string | Date | null };

const iso = (value: string | Date | null) => (value ? new Date(value).toISOString() : null);

export const toItem = (row: Row): ScheduleItem => ({
  id: row.id,
  contentType: row.contentType,
  documentId: row.entryDocumentId,
  locale: row.entryLocale ?? null,
  action: row.action,
  at: iso(row.at)!,
  status: row.runStatus as ScheduleItem['status'],
  error: row.error ?? null,
  scheduledBy: row.scheduledBy ?? null,
  finishedAt: iso(row.finishedAt),
});

export default ({ strapi }: { strapi: Strapi }) => {
  const rows = () => strapi.db.query(SCHEDULE_UID);

  /** Content types editors can schedule: the project's own, with draft and publish. */
  function assertSchedulable(uid: unknown): asserts uid is string {
    const model = typeof uid === 'string' ? strapi.contentTypes[uid] : undefined;
    if (!model || !String(uid).startsWith('api::') || !model.options?.draftAndPublish) {
      throw new errors.ValidationError(`${String(uid)} cannot be scheduled: not a content type with draft and publish.`);
    }
  }

  /** The locale to store: required for an i18n type, null otherwise. */
  function localeFor(uid: string, locale: unknown): string | null {
    if (!isLocalized(strapi, uid)) return null;
    if (typeof locale !== 'string' || !locale || locale === '*') throw new errors.ValidationError('locale is required for this content type.');
    return locale;
  }

  const checker = (ability: Ability, uid: string) =>
    strapi.plugin('content-manager').service('permission-checker').create({ userAbility: ability, model: uid });

  /** The draft version of the entry in that locale (what Publish would publish). */
  async function findEntry(uid: string, documentId: string, locale: string | null) {
    return strapi.documents(uid).findOne({ documentId, ...(locale ? { locale } : {}), status: 'draft' });
  }

  async function entryOrThrow(uid: string, documentId: unknown, locale: string | null) {
    if (typeof documentId !== 'string' || !documentId) throw new errors.ValidationError('documentId is required.');
    const entry = await findEntry(uid, documentId, locale);
    if (!entry) throw new errors.NotFoundError('Entry not found. Save it first, then schedule it.');
    return entry;
  }

  async function assertCanPublish(ability: Ability, uid: string, entry: unknown) {
    if (checker(ability, uid).cannot.publish(entry)) {
      throw new errors.ForbiddenError('You cannot publish this entry, so you cannot schedule it.');
    }
  }

  /** The title the Content Manager shows (its main field), else a common field. */
  async function titleOf(uid: string, documentId: string, locale: string | null): Promise<string | null> {
    let field: string | undefined;
    try {
      const contentTypes = strapi.plugin('content-manager').service('content-types');
      const configuration = await contentTypes.findConfiguration(contentTypes.findContentType(uid));
      field = configuration?.settings?.mainField;
    } catch {
      field = undefined;
    }
    const attributes = strapi.contentTypes[uid]?.attributes ?? {};
    const name = [field, 'title', 'shortName', 'name'].find((f) => f && f !== 'id' && attributes[f]);
    if (!name) return null;
    const entry = await strapi.db.query(uid).findOne({
      where: { documentId, ...(locale ? { locale } : {}), publishedAt: null },
      select: [name],
    });
    return entry?.[name] ?? null;
  }

  const editUrl = (uid: string, documentId: string, locale: string | null) => {
    const kind = strapi.contentTypes[uid]?.kind === 'singleType' ? 'single-types' : 'collection-types';
    const path = kind === 'single-types' ? `/content-manager/${kind}/${uid}` : `/content-manager/${kind}/${uid}/${documentId}`;
    return locale ? `${path}?plugins[i18n][locale]=${encodeURIComponent(locale)}` : path;
  };

  /** The form builder's schedules for the widget (null: no forms plugin, or no forms permission). */
  async function formSchedules(ability: Ability, user: unknown, until: Date): Promise<{ upcoming: UpcomingItem[]; failed: UpcomingItem[] } | null> {
    const service = strapi.plugin('forms')?.service('schedules');
    if (!service || !user) return null;
    const found = await service.upcoming(user, ability, until);
    if (!found) return null;
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const item = (row: any, failed: boolean): UpcomingItem => ({
      id: `form-schedule:${row.id}`,
      contentType: 'plugin::forms.form',
      documentId: row.form.documentId,
      locale: null,
      action: row.action,
      at: new Date(row.publishAt).toISOString(),
      status: failed ? 'failed' : row.scheduleState === 'running' ? 'running' : 'pending',
      error: failed ? (row.lastError ?? null) : null,
      scheduledBy: row.scheduledByName ?? null,
      finishedAt: row.finishedAt ? new Date(row.finishedAt).toISOString() : null,
      title: row.form.name ?? null,
      typeLabel: 'Form',
      url: `/plugins/forms/forms/${row.form.id}`,
    });
    return { upcoming: found.pending.map((row: unknown) => item(row, false)), failed: found.failed.map((row: unknown) => item(row, true)) };
  }

  return {
    /** One entry's schedules in one locale, for the edit-view panel. */
    async forEntry(ability: Ability, query: { contentType?: unknown; documentId?: unknown; locale?: unknown }): Promise<EntrySchedules> {
      assertSchedulable(query.contentType);
      const uid = query.contentType;
      const locale = localeFor(uid, query.locale);
      const entry = await entryOrThrow(uid, query.documentId, locale);
      const check = checker(ability, uid);
      if (check.cannot.read(entry)) throw new errors.ForbiddenError('You cannot read this entry.');
      const where = { contentType: uid, entryDocumentId: entry.documentId, entryLocale: locale };
      const pending: Row[] = await rows().findMany({ where: { ...where, runStatus: { $in: ['pending', 'running'] } }, orderBy: [{ at: 'asc' }, { id: 'asc' }] });
      const history: Row[] = await rows().findMany({
        where: { ...where, runStatus: { $in: ['done', 'failed', 'cancelled'] } },
        orderBy: [{ updatedAt: 'desc' }, { id: 'desc' }],
        limit: HISTORY_SIZE,
      });
      return { canSchedule: check.can.publish(entry), pending: pending.map(toItem), history: history.map(toItem) };
    },

    /**
     * Sets the time of one action (publish or unpublish) of one entry in one
     * locale. A pending action of the same kind is replaced (cancelled).
     */
    async create(ability: Ability, user: { id?: number; firstname?: string; lastname?: string; email?: string } | undefined, body: Partial<CreateScheduleBody>): Promise<ScheduleItem> {
      assertSchedulable(body?.contentType);
      const uid = body.contentType;
      if (body.action !== 'publish' && body.action !== 'unpublish') throw new errors.ValidationError('action must be "publish" or "unpublish".');
      const at = new Date(typeof body.at === 'string' ? body.at : NaN);
      if (Number.isNaN(at.getTime())) throw new errors.ValidationError('at must be an ISO 8601 date-time.');
      if (at.getTime() < Date.now() - PAST_TOLERANCE_MS) throw new errors.ValidationError('Pick a time in the future.');
      const locale = localeFor(uid, body.locale);
      const entry = await entryOrThrow(uid, body.documentId, locale);
      await assertCanPublish(ability, uid, entry);

      const scheduledBy = user ? [user.firstname, user.lastname].filter(Boolean).join(' ') || user.email || null : null;
      const key = { contentType: uid, entryDocumentId: entry.documentId, entryLocale: locale, action: body.action };
      const row: Row = await strapi.db.transaction(async () => {
        await rows().updateMany({ where: { ...key, runStatus: 'pending' }, data: { runStatus: 'cancelled', finishedAt: new Date() } });
        return rows().create({ data: { ...key, at, runStatus: 'pending', attempts: 0, scheduledBy, scheduledById: user?.id ?? null } });
      });
      return toItem(row);
    },

    /** Cancels a pending schedule. */
    async cancel(ability: Ability, id: unknown): Promise<ScheduleItem> {
      const row: Row | null = await rows().findOne({ where: { id: Number(id) } });
      if (!row) throw new errors.NotFoundError('Schedule not found.');
      const entry = await findEntry(row.contentType, row.entryDocumentId, row.entryLocale);
      // An entry deleted in the meantime: the type-level right is enough.
      await assertCanPublish(ability, row.contentType, entry ?? undefined);
      if (row.runStatus !== 'pending') throw new errors.ValidationError(`This schedule is ${row.runStatus}, not pending.`);
      const { count } = await rows().updateMany({ where: { id: row.id, runStatus: 'pending' }, data: { runStatus: 'cancelled', finishedAt: new Date() } });
      if (count !== 1) throw new errors.ValidationError('This schedule has just started running.');
      return toItem({ ...row, runStatus: 'cancelled', finishedAt: new Date() });
    },

    /**
     * Pending in the next `days`, and failures of the last 7 days, of the
     * types the user can read, plus the form builder's schedules of the
     * forms the user may see (when the forms plugin is loaded).
     */
    async upcoming(ability: Ability, days: number, user?: unknown): Promise<UpcomingSchedules> {
      const now = Date.now();
      const until = new Date(now + days * DAY);
      const types = Object.keys(strapi.contentTypes).filter(
        (uid) => uid.startsWith('api::') && strapi.contentTypes[uid].options?.draftAndPublish && ability?.can(READ, uid),
      );
      const forms = await formSchedules(ability, user, until);
      if (!types.length && !forms) throw new errors.ForbiddenError('You cannot read any content that can be scheduled.');
      const pending: Row[] = types.length
        ? await rows().findMany({
            where: { contentType: { $in: types }, runStatus: { $in: ['pending', 'running'] }, at: { $lte: until } },
            orderBy: [{ at: 'asc' }, { id: 'asc' }],
            limit: 50,
          })
        : [];
      const failed: Row[] = types.length
        ? await rows().findMany({
            where: { contentType: { $in: types }, runStatus: 'failed', finishedAt: { $gte: new Date(now - 7 * DAY) } },
            orderBy: [{ finishedAt: 'desc' }, { id: 'desc' }],
            limit: 20,
          })
        : [];
      const describe = async (row: Row): Promise<UpcomingItem> => ({
        ...toItem(row),
        title: await titleOf(row.contentType, row.entryDocumentId, row.entryLocale),
        typeLabel: strapi.contentTypes[row.contentType]?.info?.displayName ?? row.contentType,
        url: editUrl(row.contentType, row.entryDocumentId, row.entryLocale),
      });
      const byAt = (a: UpcomingItem, b: UpcomingItem) => a.at.localeCompare(b.at);
      const byFinished = (a: UpcomingItem, b: UpcomingItem) => (b.finishedAt ?? '').localeCompare(a.finishedAt ?? '');
      return {
        days,
        upcoming: [...(await Promise.all(pending.map(describe))), ...(forms?.upcoming ?? [])].sort(byAt),
        failed: [...(await Promise.all(failed.map(describe))), ...(forms?.failed ?? [])].sort(byFinished),
      };
    },

    /**
     * After a delete: pending schedules of locales that no longer exist are
     * cancelled (they would only fail).
     */
    async cancelForDeleted(uid: string, documentId: string) {
      if (!documentId) return;
      const left: Array<{ locale: string | null }> = await strapi.db.query(uid).findMany({ where: { documentId }, select: isLocalized(strapi, uid) ? ['locale'] : ['id'] });
      const locales = [...new Set(left.map((e) => e.locale ?? null))];
      const where: Record<string, unknown> = { contentType: uid, entryDocumentId: documentId, runStatus: 'pending' };
      if (left.length && isLocalized(strapi, uid)) where.entryLocale = { $notIn: locales };
      else if (left.length) return;
      await rows().updateMany({ where, data: { runStatus: 'cancelled', finishedAt: new Date(), error: 'The entry was deleted.' } });
    },
  };
};
