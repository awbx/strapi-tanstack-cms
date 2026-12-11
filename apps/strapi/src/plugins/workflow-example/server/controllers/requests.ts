/**
 * Content API: the signed-in user's requests (`/api/workflow-example/requests`).
 * Submitters may change and submit; watchers may read, comment and follow the
 * stream; anyone else gets 404.
 */
import { PassThrough } from 'node:stream';

import { errors } from '@strapi/utils';
import {
  SSE_EVENTS,
  commentBodySchema,
  requestCreateBodySchema,
  requestUpdateBodySchema,
  type RequestCreate,
  type RequestDraft,
  type CommentInput,
} from '@cms/strapi-schemas/workflow-example';

import { serialize, serializeComment, type Viewer } from '../services/requests';
import { getConfig, getService, parseData } from '../utils';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Ctx = any;

const requireUser = (ctx: Ctx): number => {
  if (!ctx.state.user) throw new errors.UnauthorizedError('Missing authentication');
  return ctx.state.user.id;
};
const viewerOf = (userId: number): Viewer => ({ kind: 'user', userId });

export default () => {
  const requests = () => getService('requests');

  return {
    /** GET /requests -> { data: Request[] } */
    async list(ctx: Ctx) {
      const userId = requireUser(ctx);
      ctx.body = { data: await requests().listForUser(userId) };
    },

    /** GET /requests/:documentId -> { data: Request } */
    async get(ctx: Ctx) {
      const userId = requireUser(ctx);
      const row = await requests().findForUser(ctx.params.documentId, userId);
      ctx.body = { data: serialize(row, viewerOf(userId)) };
    },

    /** POST /requests { data } -> 201 { data: Request } (a draft) */
    async create(ctx: Ctx) {
      const userId = requireUser(ctx);
      const data = parseData<RequestCreate>(requestCreateBodySchema, ctx.request.body);
      const row = await requests().create(userId, data);
      ctx.status = 201;
      ctx.body = { data: serialize(row, viewerOf(userId)) };
    },

    /** PUT /requests/:documentId { data } -> { data: Request } */
    async update(ctx: Ctx) {
      const userId = requireUser(ctx);
      const data = parseData<RequestDraft>(requestUpdateBodySchema, ctx.request.body);
      const row = await requests().findOwned(ctx.params.documentId, userId);
      ctx.body = { data: serialize(await requests().update(row, userId, data), viewerOf(userId)) };
    },

    /** POST /requests/:documentId/submit -> { data: Request } */
    async submit(ctx: Ctx) {
      const userId = requireUser(ctx);
      const row = await requests().findOwned(ctx.params.documentId, userId);
      ctx.body = { data: serialize(await requests().submit(row, userId), viewerOf(userId)) };
    },

    /** POST /requests/:documentId/comments { data: { body } } -> 201 { data: Comment } */
    async comment(ctx: Ctx) {
      const userId = requireUser(ctx);
      const { body } = parseData<CommentInput>(commentBodySchema, ctx.request.body);
      const row = await requests().findForUser(ctx.params.documentId, userId);
      const comment = await requests().comment(row, body, viewerOf(userId));
      ctx.status = 201;
      ctx.body = { data: serializeComment(comment, viewerOf(userId)) };
    },

    /**
     * GET /requests/:documentId/events -> text/event-stream
     *
     *   event: status   data: { status, lastNote, updatedAt }   on connect and on every transition
     *   event: comment  data: Comment                            on every new comment
     *   : ping                                                   every heartbeatInterval (25 s)
     *
     * Closes when the client goes away, or when the user loses access.
     */
    async events(ctx: Ctx) {
      const userId = requireUser(ctx);
      const viewer = viewerOf(userId);
      const { documentId } = ctx.params;
      const first = await requests().findForUser(documentId, userId);

      ctx.request.socket.setTimeout(0);
      ctx.req.socket.setNoDelay(true);
      ctx.req.socket.setKeepAlive(true);
      ctx.set({
        'Content-Type': 'text/event-stream; charset=utf-8',
        'Cache-Control': 'no-cache, no-transform',
        Connection: 'keep-alive',
        // nginx (and the client's proxy) must not buffer it.
        'X-Accel-Buffering': 'no',
      });
      ctx.status = 200;
      const stream = new PassThrough();
      ctx.body = stream;

      const send = (event: string, data: unknown) => stream.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
      let last = { status: first.requestStatus, lastNote: first.lastNote ?? null };
      const seen = new Set<string>((first.comments ?? []).map((c: { documentId: string }) => c.documentId));
      // Reconnect after 3 s if the connection drops (EventSource default otherwise).
      stream.write('retry: 3000\n\n');
      send(SSE_EVENTS.status, { ...last, updatedAt: new Date(first.updatedAt).toISOString() });

      let closed = false;
      let refreshing: Promise<void> | undefined;
      let again = false;
      const refresh = async () => {
        if (closed) return;
        if (refreshing) {
          again = true;
          return;
        }
        refreshing = (async () => {
          do {
            again = false;
            let row;
            try {
              row = await requests().findForUser(documentId, userId);
            } catch {
              close(); // deleted, or no longer watched
              return;
            }
            if (row.requestStatus !== last.status || (row.lastNote ?? null) !== last.lastNote) {
              last = { status: row.requestStatus, lastNote: row.lastNote ?? null };
              send(SSE_EVENTS.status, { ...last, updatedAt: new Date(row.updatedAt).toISOString() });
            }
            for (const comment of row.comments ?? []) {
              if (seen.has(comment.documentId)) continue;
              seen.add(comment.documentId);
              send(SSE_EVENTS.comment, serializeComment(comment, viewer));
            }
          } while (again && !closed);
        })().finally(() => {
          refreshing = undefined;
        });
      };

      const unsubscribe = getService('events').subscribe(documentId, new Date(first.updatedAt).toISOString(), refresh);
      const heartbeat = setInterval(() => stream.write(': ping\n\n'), getConfig().heartbeatInterval);
      function close() {
        if (closed) return;
        closed = true;
        clearInterval(heartbeat);
        unsubscribe();
        stream.end();
      }
      ctx.req.on('close', close);
      stream.on('error', close);
    },
  };
};
