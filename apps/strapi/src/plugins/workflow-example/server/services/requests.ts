/**
 * Requests: ownership, validation, the state machine and serialization. The
 * only place a request changes, for the Content API and the admin alike.
 *
 * - The state machine is `TRANSITIONS` of @cms/strapi-schemas/workflow-example;
 *   a transition is applied with a guarded update (`WHERE request_status = from`), so
 *   two staff members (or replicas) cannot both move the same request.
 * - Relations are read with an explicit populate (`POPULATE`) and serialized
 *   to safe fields: names, never the email of another user.
 * - Every change notifies the event hub (SSE).
 */
import { errors } from '@strapi/utils';
import {
  canEdit,
  findTransition,
  requestInputSchema,
  type Actor,
  type Comment,
  type HistoryEntry,
  type RequestDraft,
  type RequestStatus,
  type WorkflowRequest,
} from '@cms/strapi-schemas/workflow-example';

import { COMMENT_UID, EQUIPMENT_UID, LOCATION_UID, REQUEST_UID } from '../content-types';
import { USER_UID, fieldErrors, getService, refused, type FieldError } from '../utils';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Row = any;
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Strapi = any;

/** Who is looking: a site user (Content API) or a staff member (admin). */
export type Viewer = { kind: 'user'; userId: number } | { kind: 'staff'; adminId: number };

/**
 * Explicit, nested populate: the location with its site, the items with their
 * equipment, comments with their authors. `fields` keep every relation to
 * what serialization needs.
 */
export const POPULATE = {
  location: { fields: ['documentId', 'name', 'kind', 'capacity'], populate: { site: { fields: ['documentId', 'name'] } } },
  items: { populate: { equipment: { fields: ['documentId', 'name', 'sku'] } } },
  tags: { fields: ['documentId', 'name', 'slug'] },
  watchers: { fields: ['id', 'username', 'email'] },
  submitter: { fields: ['id', 'username', 'email'] },
  reviewer: { fields: ['id', 'firstname', 'lastname'] },
  comments: {
    fields: ['documentId', 'body', 'authorType', 'createdAt'],
    sort: ['createdAt:asc', 'id:asc'],
    populate: { author: { fields: ['id', 'username'] }, adminAuthor: { fields: ['id', 'firstname', 'lastname'] } },
  },
} as const;

const iso = (value: unknown): string => (value ? new Date(value as string).toISOString() : '');
const adminName = (admin: Row) => [admin?.firstname, admin?.lastname].filter(Boolean).join(' ') || 'Staff';

export function serializeComment(comment: Row, viewer: Viewer): Comment {
  const staff = comment.authorType === 'staff';
  return {
    documentId: comment.documentId,
    body: comment.body,
    authorType: staff ? 'staff' : 'user',
    authorName: staff ? adminName(comment.adminAuthor) : (comment.author?.username ?? 'Former user'),
    mine:
      viewer.kind === 'user'
        ? !staff && comment.author?.id === viewer.userId
        : staff && comment.adminAuthor?.id === viewer.adminId,
    createdAt: iso(comment.createdAt),
  };
}

export function serialize(row: Row, viewer: Viewer): WorkflowRequest {
  const owner = viewer.kind === 'staff' || row.submitter?.id === viewer.userId;
  return {
    documentId: row.documentId,
    kind: row.kind,
    title: row.title ?? '',
    description: row.description ?? null,
    neededOn: row.neededOn ?? null,
    location: row.location
      ? {
          documentId: row.location.documentId,
          name: row.location.name,
          kind: row.location.kind,
          capacity: row.location.capacity ?? null,
          site: row.location.site ? { documentId: row.location.site.documentId, name: row.location.site.name } : null,
        }
      : null,
    items: (row.items ?? []).map((item: Row) => ({
      equipment: item.equipment
        ? { documentId: item.equipment.documentId, name: item.equipment.name, sku: item.equipment.sku }
        : null,
      quantity: item.quantity,
      note: item.note ?? null,
    })),
    contactName: row.contactName ?? null,
    contactEmail: row.contactEmail ?? null,
    contactPhone: row.contactPhone || null,
    tags: (row.tags ?? []).map((tag: Row) => ({ documentId: tag.documentId, name: tag.name, slug: tag.slug ?? null })),
    watchers: (row.watchers ?? []).map((user: Row) => (owner ? { name: user.username, email: user.email } : { name: user.username })),
    status: row.requestStatus,
    lastNote: row.lastNote ?? null,
    history: Array.isArray(row.history) ? row.history : [],
    reviewer: row.reviewer ? { name: adminName(row.reviewer) } : null,
    comments: (row.comments ?? []).map((comment: Row) => serializeComment(comment, viewer)),
    access: owner ? 'owner' : 'watcher',
    createdAt: iso(row.createdAt),
    updatedAt: iso(row.updatedAt),
  };
}

/** The stored request as a `RequestInput`, to validate it whole on submit. */
function asInput(row: Row) {
  const input: Record<string, unknown> = {
    kind: row.kind,
    title: row.title ?? '',
    neededOn: row.neededOn ?? '',
    contactName: row.contactName ?? '',
    contactEmail: row.contactEmail ?? '',
  };
  if (row.description) input.description = row.description;
  if (row.contactPhone) input.contactPhone = row.contactPhone;
  if (row.location) input.location = row.location.documentId;
  if (row.items?.length) {
    input.items = row.items.map((item: Row) => ({
      equipment: item.equipment?.documentId ?? '',
      quantity: item.quantity,
      ...(item.note ? { note: item.note } : {}),
    }));
  }
  if (row.tags?.length) input.tags = row.tags.map((tag: Row) => tag.documentId);
  if (row.watchers?.length) input.watchers = row.watchers.map((user: Row) => user.email);
  return input;
}

export default ({ strapi }: { strapi: Strapi }) => {
  const documents = () => strapi.documents(REQUEST_UID);
  const events = () => getService('events');

  const ownFilter = (userId: number) => ({ $or: [{ submitter: { id: userId } }, { watchers: { id: userId } }] });

  /**
   * Relations given as document ids (and watchers as emails) checked against
   * the database: they exist, items stay within stock. Returns the data to
   * write, relations in document-service form.
   */
  async function resolveRelations(data: RequestDraft, userId: number) {
    const issues: FieldError[] = [];
    const out: Record<string, unknown> = { ...data };

    if (data.location !== undefined) {
      if (data.location === null) out.location = null;
      else {
        const location = await strapi.documents(LOCATION_UID).findOne({ documentId: data.location, fields: ['id'] });
        if (!location) issues.push({ path: ['location'], message: 'This location does not exist' });
        else out.location = data.location;
      }
    }

    if (data.items !== undefined) {
      const ids = [...new Set(data.items.map((item) => item.equipment))];
      const found = ids.length
        ? await strapi.documents(EQUIPMENT_UID).findMany({ filters: { documentId: { $in: ids } }, fields: ['documentId', 'name', 'stock'] })
        : [];
      const byId = new Map<string, Row>(found.map((e: Row) => [e.documentId, e]));
      data.items.forEach((item, index) => {
        const equipment = byId.get(item.equipment);
        if (!equipment) issues.push({ path: ['items', index, 'equipment'], message: 'This equipment does not exist' });
        else if (item.quantity > equipment.stock) {
          issues.push({ path: ['items', index, 'quantity'], message: `Only ${equipment.stock} ${equipment.name} in stock` });
        }
      });
      out.items = data.items.map((item) => ({ equipment: item.equipment, quantity: item.quantity, note: item.note ?? null }));
    }

    if (data.tags !== undefined) {
      const ids = [...new Set(data.tags)];
      const found = ids.length
        ? await strapi.db.query('api::category.category').findMany({ where: { documentId: { $in: ids } }, select: ['documentId'] })
        : [];
      const known = new Set(found.map((tag: Row) => tag.documentId));
      data.tags.forEach((id, index) => {
        if (!known.has(id)) issues.push({ path: ['tags', index], message: 'This tag does not exist' });
      });
      out.tags = ids;
    }

    if (data.watchers !== undefined) {
      const emails = [...new Set(data.watchers.map((email) => email.trim().toLowerCase()))];
      const users = emails.length
        ? await strapi.db.query(USER_UID).findMany({ where: { email: { $in: emails } }, select: ['id', 'email'] })
        : [];
      const byEmail = new Map<string, Row>(users.map((user: Row) => [String(user.email).toLowerCase(), user]));
      data.watchers.forEach((email, index) => {
        if (!byEmail.has(email.trim().toLowerCase())) {
          issues.push({ path: ['watchers', index], message: 'No account uses this email address' });
        }
      });
      // The submitter follows the request anyway.
      out.watchers = [...byEmail.values()].filter((user) => user.id !== userId).map((user) => user.id);
    }

    if (issues.length) throw fieldErrors(issues);
    return out;
  }

  /** The document's id-level row, populated, or undefined. */
  const load = (documentId: string, filters: Record<string, unknown> = {}) =>
    documents().findFirst({ filters: { documentId, ...filters }, populate: POPULATE });

  return {
    /** The user's requests (submitted by them or watched), newest first. */
    async listForUser(userId: number): Promise<WorkflowRequest[]> {
      const rows = await documents().findMany({ filters: ownFilter(userId), sort: ['createdAt:desc', 'id:desc'], populate: POPULATE });
      return rows.map((row: Row) => serialize(row, { kind: 'user', userId }));
    },

    /** A request the user submitted or watches, or 404 (also for someone else's). */
    async findForUser(documentId: string, userId: number): Promise<Row> {
      const row = await load(documentId, ownFilter(userId));
      if (!row) throw new errors.NotFoundError('Request not found');
      return row;
    },

    /** Like findForUser, but only the submitter: watchers get 403 (they may read, not change). */
    async findOwned(documentId: string, userId: number): Promise<Row> {
      const row = await this.findForUser(documentId, userId);
      if (row.submitter?.id !== userId) throw new errors.ForbiddenError('Only the person who filed this request can change it');
      return row;
    },

    async findForStaff(documentId: string): Promise<Row> {
      const row = await load(documentId);
      if (!row) throw new errors.NotFoundError('Request not found');
      return row;
    },

    async create(userId: number, data: RequestDraft & { kind: string }): Promise<Row> {
      const resolved = await resolveRelations(data, userId);
      const created = await documents().create({
        data: { ...resolved, requestStatus: 'draft', history: [], submitter: userId },
      });
      return load(created.documentId);
    },

    /** Changes the fields present; only the submitter, only in draft or changes_requested. */
    async update(row: Row, userId: number, data: RequestDraft): Promise<Row> {
      if (!canEdit(row.requestStatus)) throw refused('not_editable', `A request that is ${row.requestStatus.replace('_', ' ')} cannot be edited`);
      const resolved = await resolveRelations(data, userId);
      await documents().update({ documentId: row.documentId, data: resolved });
      events().notify(row.documentId);
      return load(row.documentId);
    },

    /** Validates the whole request (fields, then relations), then draft/changes_requested → submitted. */
    async submit(row: Row, userId: number): Promise<Row> {
      const input = asInput(row);
      const result = requestInputSchema.safeParse(input);
      if (!result.success) {
        throw fieldErrors(
          result.error.issues.map((issue) => ({ path: issue.path.map((p) => (typeof p === 'number' ? p : String(p))), message: issue.message })),
          'The request is incomplete',
        );
      }
      // Stock may have changed since the items were saved.
      await resolveRelations({ items: result.data.items, location: result.data.location }, userId);
      return this.transition(row, 'submitted', 'user');
    },

    /**
     * Applies a transition of the state machine, or refuses it. Guarded on the
     * current status, so a concurrent change makes this one fail (409-like 400).
     */
    async transition(row: Row, to: RequestStatus, actor: Actor, options: { note?: string; adminId?: number } = {}): Promise<Row> {
      const transition = findTransition(row.requestStatus, to, actor);
      if (!transition) {
        throw refused('invalid_transition', `A request that is ${row.requestStatus.replace('_', ' ')} cannot move to ${to.replace('_', ' ')}`);
      }
      const note = options.note?.trim() || undefined;
      if (transition.note === 'required' && !note) throw refused('note_required', 'Add a note for the requester');

      const entry: HistoryEntry = { from: row.requestStatus, to, at: new Date().toISOString(), by: actor, ...(note ? { note } : {}) };
      const history = [...(Array.isArray(row.history) ? row.history : []), entry];
      const data: Record<string, unknown> = { requestStatus: to, history, updatedAt: new Date() };
      // The note the user sees: set by staff, cleared when the user resubmits.
      if (actor === 'staff') data.lastNote = note ?? null;
      else data.lastNote = null;

      const { count } = await strapi.db.query(REQUEST_UID).updateMany({ where: { documentId: row.documentId, requestStatus: row.requestStatus }, data });
      if (!count) throw refused('conflict', 'The request changed in the meantime: reload it');
      if (to === 'in_review' && options.adminId) {
        await documents().update({ documentId: row.documentId, data: { reviewer: options.adminId } });
      }
      events().notify(row.documentId);
      strapi.log.info(`[workflow-example] ${row.documentId}: ${row.requestStatus} -> ${to} (${actor})`);
      return load(row.documentId);
    },

    /** A comment by the user (submitter or watcher) or by staff. */
    async comment(row: Row, body: string, author: Viewer): Promise<Row> {
      const comment = await strapi.documents(COMMENT_UID).create({
        data: {
          body: body.trim(),
          authorType: author.kind,
          request: row.documentId,
          ...(author.kind === 'user' ? { author: author.userId } : { adminAuthor: author.adminId }),
        },
        fields: ['documentId', 'body', 'authorType', 'createdAt'],
        populate: POPULATE.comments.populate,
      });
      // Bumps updatedAt: other replicas' SSE streams notice the comment.
      await strapi.db.query(REQUEST_UID).updateMany({ where: { documentId: row.documentId }, data: { updatedAt: new Date() } });
      events().notify(row.documentId);
      return comment;
    },

    /** Admin list: filters by status, newest first, paginated. */
    async listForStaff({ status, page = 1, pageSize = 20 }: { status?: string; page?: number; pageSize?: number }) {
      const filters = status ? { requestStatus: status } : {};
      const [rows, total] = await Promise.all([
        documents().findMany({
          filters,
          sort: ['updatedAt:desc', 'id:desc'],
          fields: ['documentId', 'kind', 'title', 'requestStatus', 'neededOn', 'createdAt', 'updatedAt'],
          populate: { submitter: { fields: ['username', 'email'] }, location: { fields: ['name'] } },
          start: (page - 1) * pageSize,
          limit: pageSize,
        }),
        documents().count({ filters }),
      ]);
      return { rows, pagination: { page, pageSize, total, pageCount: Math.max(1, Math.ceil(total / pageSize)) } };
    },

    /** Counts per status and the newest submitted requests, for the homepage widget. */
    async stats() {
      const counts = await strapi.db
        .connection(strapi.db.metadata.get(REQUEST_UID).tableName)
        .select('request_status as status')
        .count({ count: '*' })
        .groupBy('request_status');
      const byStatus: Record<string, number> = {};
      for (const row of counts) byStatus[row.status] = Number(row.count);
      const newest = await documents().findMany({
        filters: { requestStatus: 'submitted' },
        sort: ['updatedAt:desc', 'id:desc'],
        fields: ['documentId', 'kind', 'title', 'updatedAt'],
        populate: { submitter: { fields: ['username'] } },
        limit: 5,
      });
      return { byStatus, newest };
    },
  };
};
