/**
 * Public routes (`/api/forms/*`, packages/forms/SPEC.md §11) and admin
 * routes (`/forms/*`).
 *
 * Public: `auth: false` (no users-permissions grant to open or close by
 * mistake); request and response are the zod schemas of
 * `@cms/strapi-schemas/forms`, so `pnpm cms-types` types them for the site.
 * Bodies are limited before parsing (global::forms-body-limit).
 *
 * Admin: an RBAC action per route (`plugin::forms.has`: any of the listed
 * actions), then the form's own role restriction in the controller.
 */
import {
  formFileResponseSchema,
  formFileUploadSchema,
  formOptionsQuerySchema,
  formOptionsResponseSchema,
  formQuerySchema,
  formSlugSchema,
  formStartRequestSchema,
  formStartResponseSchema,
  formSubmissionRequestSchema,
  formSubmissionResponseSchema,
  publicFormListResponseSchema,
  publicFormResponseSchema,
} from '@cms/strapi-schemas/forms';
import { z } from 'zod';

import { ACTIONS } from '../shared/constants';

const json = (schema: unknown) => ({ 'application/json': schema });
const bySlug = { slug: formSlugSchema };
const open = { auth: false, policies: [], middlewares: [] };

export const contentApiRoutes = [
  {
    method: 'GET',
    path: '/',
    handler: 'public.list',
    config: open,
    response: publicFormListResponseSchema,
  },
  {
    method: 'GET',
    path: '/:slug',
    handler: 'public.find',
    config: open,
    request: { params: bySlug, query: formQuerySchema.shape },
    response: publicFormResponseSchema,
  },
  {
    method: 'GET',
    path: '/:slug/options/:field',
    handler: 'public.options',
    config: open,
    request: { params: { ...bySlug, field: z.string().max(200) }, query: formOptionsQuerySchema.shape },
    response: formOptionsResponseSchema,
  },
  {
    method: 'POST',
    path: '/:slug/files',
    handler: 'public.upload',
    config: open,
    request: { params: bySlug, body: { 'multipart/form-data': formFileUploadSchema } },
    response: formFileResponseSchema,
  },
  {
    method: 'POST',
    path: '/:slug/start',
    handler: 'public.start',
    config: open,
    request: { params: bySlug, body: json(formStartRequestSchema) },
    response: formStartResponseSchema,
  },
  {
    method: 'POST',
    path: '/:slug/submissions',
    handler: 'public.submit',
    config: open,
    request: { params: bySlug, body: json(formSubmissionRequestSchema) },
    response: formSubmissionResponseSchema,
  },
];

const allow = (...actions: string[]) => ({
  policies: ['admin::isAuthenticatedAdmin', { name: 'plugin::forms.has', config: { actions } }],
});
const read = allow(ACTIONS.read, ACTIONS.manage);
const manage = allow(ACTIONS.manage);

export const adminRoutes = [
  { method: 'GET', path: '/config', handler: 'admin.config', config: read },
  { method: 'GET', path: '/roles', handler: 'admin.roles', config: manage },
  { method: 'GET', path: '/forms', handler: 'admin.list', config: read },
  { method: 'POST', path: '/forms', handler: 'admin.create', config: manage },
  { method: 'POST', path: '/forms/validate', handler: 'admin.validate', config: manage },
  { method: 'GET', path: '/forms/:id', handler: 'admin.get', config: read },
  { method: 'PUT', path: '/forms/:id', handler: 'admin.update', config: manage },
  { method: 'DELETE', path: '/forms/:id', handler: 'admin.remove', config: manage },
  { method: 'POST', path: '/forms/:id/publish', handler: 'admin.publish', config: manage },
  { method: 'POST', path: '/forms/:id/schedule', handler: 'admin.schedule', config: manage },
  { method: 'DELETE', path: '/forms/:id/schedule/:scheduleId', handler: 'admin.cancelSchedule', config: manage },
  { method: 'POST', path: '/forms/:id/duplicate', handler: 'admin.duplicate', config: manage },
  { method: 'GET', path: '/forms/:id/versions', handler: 'admin.versions', config: read },
  { method: 'GET', path: '/forms/:id/versions/:version', handler: 'admin.version', config: read },
  { method: 'GET', path: '/forms/:id/stats', handler: 'admin.stats', config: read },
  { method: 'GET', path: '/forms/:id/assignees', handler: 'admin.assignees', config: allow(ACTIONS.read) },
  { method: 'GET', path: '/forms/:id/submissions', handler: 'admin.submissions', config: allow(ACTIONS.read) },
  { method: 'GET', path: '/forms/:id/submissions/export', handler: 'admin.exportSubmissions', config: allow(ACTIONS.export) },
  { method: 'POST', path: '/forms/:id/submissions/bulk', handler: 'admin.bulk', config: allow(ACTIONS.update, ACTIONS.delete) },
  { method: 'GET', path: '/forms/:id/deliveries', handler: 'admin.deliveries', config: manage },
  { method: 'POST', path: '/forms/:id/deliveries/:deliveryId/retry', handler: 'admin.retryDelivery', config: manage },
  { method: 'GET', path: '/submissions/:id', handler: 'admin.submission', config: allow(ACTIONS.read) },
  { method: 'PUT', path: '/submissions/:id', handler: 'admin.updateSubmission', config: allow(ACTIONS.update) },
  { method: 'DELETE', path: '/submissions/:id', handler: 'admin.deleteSubmission', config: allow(ACTIONS.delete) },
  { method: 'GET', path: '/files/:ref', handler: 'admin.download', config: allow(ACTIONS.read) },
];

export default {
  'content-api': { type: 'content-api', routes: contentApiRoutes },
  admin: { type: 'admin', routes: adminRoutes },
};
