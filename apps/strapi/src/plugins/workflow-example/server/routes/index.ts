/**
 * Content API (`/api/workflow-example/*`, signed-in users) and admin routes
 * (`/workflow-example/*`, admin permissions).
 *
 * Content API `request`/`response` are the zod schemas of
 * `@cms/strapi-schemas/workflow-example`: `strapi openapi generate` documents
 * them so `$api` is typed (`pnpm cms-types`); the controllers parse bodies with
 * the same objects. The SSE route has no response schema (untyped).
 *
 * Access to the Content API goes through users-permissions: bootstrap grants
 * these actions to every role but public. Each controller then scopes to the
 * user's own requests (submitter, or watcher for reading).
 */
import {
  commentBodySchema,
  commentResponseSchema,
  documentIdSchema,
  equipmentListResponseSchema,
  requestCreateBodySchema,
  requestListResponseSchema,
  requestResponseSchema,
  requestUpdateBodySchema,
  siteListResponseSchema,
  tagListResponseSchema,
} from '@cms/strapi-schemas/workflow-example';

const json = (schema: unknown) => ({ 'application/json': schema });
const byDocumentId = { params: { documentId: documentIdSchema } };

export const contentApiRoutes = [
  { method: 'GET', path: '/requests', handler: 'requests.list', response: requestListResponseSchema },
  {
    method: 'POST',
    path: '/requests',
    handler: 'requests.create',
    request: { body: json(requestCreateBodySchema) },
    response: requestResponseSchema,
  },
  {
    method: 'GET',
    path: '/requests/:documentId',
    handler: 'requests.get',
    request: byDocumentId,
    response: requestResponseSchema,
  },
  {
    method: 'PUT',
    path: '/requests/:documentId',
    handler: 'requests.update',
    request: { ...byDocumentId, body: json(requestUpdateBodySchema) },
    response: requestResponseSchema,
  },
  {
    method: 'POST',
    path: '/requests/:documentId/submit',
    handler: 'requests.submit',
    request: byDocumentId,
    response: requestResponseSchema,
  },
  {
    method: 'POST',
    path: '/requests/:documentId/comments',
    handler: 'requests.comment',
    request: { ...byDocumentId, body: json(commentBodySchema) },
    response: commentResponseSchema,
  },
  // text/event-stream: `event: status` / `event: comment` (no JSON response schema).
  { method: 'GET', path: '/requests/:documentId/events', handler: 'requests.events', request: byDocumentId },
  // Reference data for the form: sites with their locations, equipment, tags.
  { method: 'GET', path: '/sites', handler: 'catalog.sites', response: siteListResponseSchema },
  { method: 'GET', path: '/equipment', handler: 'catalog.equipment', response: equipmentListResponseSchema },
  { method: 'GET', path: '/tags', handler: 'catalog.tags', response: tagListResponseSchema },
].map((route) => ({ ...route, config: { policies: [], middlewares: [] } }));

/** users-permissions actions of the Content API routes. */
export const contentApiActions = contentApiRoutes.map((route) => `plugin::workflow-example.${route.handler}`);

const can = (action: 'read' | 'review') => ({
  policies: ['admin::isAuthenticatedAdmin', { name: 'admin::hasPermissions', config: { actions: [`plugin::workflow-example.${action}`] } }],
});

export const adminRoutes = [
  { method: 'GET', path: '/requests', handler: 'admin.list', config: can('read') },
  { method: 'GET', path: '/stats', handler: 'admin.stats', config: can('read') },
  { method: 'GET', path: '/requests/:documentId', handler: 'admin.get', config: can('read') },
  { method: 'POST', path: '/requests/:documentId/transition', handler: 'admin.transition', config: can('review') },
  { method: 'POST', path: '/requests/:documentId/comments', handler: 'admin.comment', config: can('review') },
];

export default {
  'content-api': { type: 'content-api', routes: contentApiRoutes },
  admin: { type: 'admin', routes: adminRoutes },
};
