/**
 * Admin routes (`/workflow-example/*`): the staff's view of every request.
 * `plugin::workflow-example.read` lists and reads, `.review` transitions and
 * comments (routes/index.ts).
 */
import { errors } from '@strapi/utils';
import { REQUEST_STATUSES, allowedTransitions, type RequestStatus } from '@cms/strapi-schemas/workflow-example';

import { serialize, serializeComment, type Viewer } from '../services/requests';
import { getService } from '../utils';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Ctx = any;
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Row = any;

const staffOf = (ctx: Ctx): Viewer => ({ kind: 'staff', adminId: ctx.state.user.id });

/** The request as staff see it: everything, plus who filed it and what they may do next. */
const forStaff = (row: Row, viewer: Viewer) => ({
  ...serialize(row, viewer),
  submitter: row.submitter ? { username: row.submitter.username, email: row.submitter.email } : null,
  transitions: allowedTransitions(row.requestStatus, 'staff'),
});

const isStatus = (value: unknown): value is RequestStatus => (REQUEST_STATUSES as readonly unknown[]).includes(value);

export default () => {
  const requests = () => getService('requests');

  return {
    /** GET /requests?status=&page=&pageSize= */
    async list(ctx: Ctx) {
      const { status, page, pageSize } = ctx.query;
      if (status && !isStatus(status)) throw new errors.ValidationError('Unknown status');
      const result = await requests().listForStaff({
        status,
        page: Math.max(1, Number(page) || 1),
        pageSize: Math.min(100, Math.max(1, Number(pageSize) || 20)),
      });
      ctx.body = {
        data: result.rows.map((row: Row) => ({
          documentId: row.documentId,
          kind: row.kind,
          title: row.title ?? '',
          status: row.requestStatus,
          neededOn: row.neededOn ?? null,
          location: row.location?.name ?? null,
          submitter: row.submitter?.username ?? null,
          createdAt: row.createdAt,
          updatedAt: row.updatedAt,
        })),
        meta: { pagination: result.pagination },
      };
    },

    /** GET /stats: counts per status and the newest submitted requests (homepage widget). */
    async stats(ctx: Ctx) {
      const { byStatus, newest } = await requests().stats();
      ctx.body = {
        data: {
          counts: Object.fromEntries(REQUEST_STATUSES.map((status) => [status, byStatus[status] ?? 0])),
          newest: newest.map((row: Row) => ({
            documentId: row.documentId,
            kind: row.kind,
            title: row.title ?? '',
            submitter: row.submitter?.username ?? null,
            updatedAt: row.updatedAt,
          })),
        },
      };
    },

    /** GET /requests/:documentId */
    async get(ctx: Ctx) {
      const row = await requests().findForStaff(ctx.params.documentId);
      ctx.body = { data: forStaff(row, staffOf(ctx)) };
    },

    /** POST /requests/:documentId/transition { to, note? } */
    async transition(ctx: Ctx) {
      const { to, note } = ctx.request.body ?? {};
      if (!isStatus(to)) throw new errors.ValidationError('Unknown status', { errors: [{ path: ['to'], message: 'Unknown status', name: 'ValidationError' }] });
      if (note !== undefined && (typeof note !== 'string' || note.length > 2000)) {
        throw new errors.ValidationError('Invalid note', { errors: [{ path: ['note'], message: 'At most 2000 characters', name: 'ValidationError' }] });
      }
      const row = await requests().findForStaff(ctx.params.documentId);
      const viewer = staffOf(ctx);
      const updated = await requests().transition(row, to, 'staff', { note, adminId: ctx.state.user.id });
      ctx.body = { data: forStaff(updated, viewer) };
    },

    /** POST /requests/:documentId/comments { body } */
    async comment(ctx: Ctx) {
      const body = ctx.request.body?.body;
      if (typeof body !== 'string' || !body.trim() || body.length > 2000) {
        throw new errors.ValidationError('Invalid comment', { errors: [{ path: ['body'], message: 'Write 1 to 2000 characters', name: 'ValidationError' }] });
      }
      const row = await requests().findForStaff(ctx.params.documentId);
      const viewer = staffOf(ctx);
      const comment = await requests().comment(row, body, viewer);
      ctx.status = 201;
      ctx.body = { data: serializeComment(comment, viewer) };
    },
  };
};
