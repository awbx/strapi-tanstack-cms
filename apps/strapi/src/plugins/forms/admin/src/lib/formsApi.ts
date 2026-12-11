/**
 * The plugin's admin requests on the admin's own data layer (the RTK Query
 * `adminApi` the Content Manager uses): cached between screens, deduplicated,
 * aborted when nothing needs them any more, refetched after a change.
 * Same routes and bodies as useFetchClient (server/routes.ts).
 */
import { adminApi } from '@strapi/strapi/admin';

import { API, errorLines, type Delivery, type FormAdmin, type FormListItem, type SiteConfig } from '../api';

const TAG = 'FormsPluginForm' as const;
const DELIVERIES = 'FormsPluginDelivery' as const;

export interface AdminRole {
  id: number;
  name: string;
  superAdmin: boolean;
}

export interface Reader {
  id: number;
  name: string;
  email: string;
}

export interface DeliveryPage {
  data: Delivery[];
  meta: { pagination: { page?: number; pageCount: number; total: number } };
}

const formsApi = adminApi.enhanceEndpoints({ addTagTypes: [TAG, DELIVERIES] }).injectEndpoints({
  endpoints: (build) => ({
    formsPluginList: build.query<FormListItem[], void>({
      query: () => `${API}/forms`,
      transformResponse: (response: { data: FormListItem[] }) => response.data,
      providesTags: [{ type: TAG, id: 'LIST' }],
    }),
    formsPluginForm: build.query<FormAdmin, number>({
      query: (id) => `${API}/forms/${id}`,
      transformResponse: (response: { data: FormAdmin }) => response.data,
      providesTags: (_result, _error, id) => [{ type: TAG, id }],
    }),
    formsPluginConfig: build.query<SiteConfig, void>({
      query: () => `${API}/config`,
      transformResponse: (response: { data: SiteConfig }) => response.data,
    }),
    formsPluginRoles: build.query<AdminRole[], void>({
      query: () => `${API}/roles`,
      transformResponse: (response: { data: AdminRole[] }) => response.data,
    }),
    formsPluginReaders: build.query<Reader[], number>({
      query: (id) => `${API}/forms/${id}/assignees`,
      transformResponse: (response: { data: Reader[] }) => response.data,
    }),
    formsPluginDeliveries: build.query<DeliveryPage, { formId: number; page: number }>({
      query: ({ formId, page }) => `${API}/forms/${formId}/deliveries?page=${page}`,
      providesTags: (_result, _error, { formId }) => [{ type: DELIVERIES, id: formId }],
    }),
    formsPluginCreate: build.mutation<FormAdmin, { name: string; slug: string; definition: unknown }>({
      query: (data) => ({ url: `${API}/forms`, method: 'POST', data }),
      transformResponse: (response: { data: FormAdmin }) => response.data,
      invalidatesTags: [{ type: TAG, id: 'LIST' }],
    }),
    formsPluginDuplicate: build.mutation<FormAdmin, number>({
      query: (id) => ({ url: `${API}/forms/${id}/duplicate`, method: 'POST' }),
      transformResponse: (response: { data: FormAdmin }) => response.data,
      invalidatesTags: [{ type: TAG, id: 'LIST' }],
    }),
    formsPluginDelete: build.mutation<unknown, number>({
      query: (id) => ({ url: `${API}/forms/${id}`, method: 'DELETE' }),
      invalidatesTags: (_result, _error, id) => [{ type: TAG, id: 'LIST' }, { type: TAG, id }],
    }),
    formsPluginRetryDelivery: build.mutation<unknown, { formId: number; id: number }>({
      query: ({ formId, id }) => ({ url: `${API}/forms/${formId}/deliveries/${id}/retry`, method: 'POST' }),
      invalidatesTags: (_result, _error, { formId }) => [{ type: DELIVERIES, id: formId }],
    }),
    /** No request: marks a form (and the list) stale after the builder saved, published or scheduled with its own requests. */
    formsPluginInvalidate: build.mutation<null, number>({
      queryFn: () => ({ data: null }),
      invalidatesTags: (_result, _error, id) => [{ type: TAG, id }, { type: TAG, id: 'LIST' }],
    }),
  }),
  overrideExisting: false,
});

export const {
  useFormsPluginListQuery,
  useFormsPluginFormQuery,
  useFormsPluginConfigQuery,
  useFormsPluginRolesQuery,
  useFormsPluginReadersQuery,
  useFormsPluginDeliveriesQuery,
  useFormsPluginCreateMutation,
  useFormsPluginDuplicateMutation,
  useFormsPluginDeleteMutation,
  useFormsPluginRetryDeliveryMutation,
  useFormsPluginInvalidateMutation,
} = formsApi;

/** Lines of a failed request, from useFetchClient (`error.response.data.error`) or the data layer (the error body itself). */
export function apiErrorLines(error: unknown): string[] {
  const body = error as { message?: string; details?: unknown; response?: unknown } | undefined;
  if (body && !body.response && typeof body.message === 'string' && 'details' in body) return errorLines({ response: { data: { error: body } } });
  return errorLines(error);
}

/** Field errors of a failed save, keyed by dotted path (`webhooks.0.url`). */
export function fieldErrors(error: unknown): Record<string, string> {
  const body = (error as { response?: { data?: { error?: unknown } } })?.response?.data?.error ?? error;
  const errors = (body as { details?: { errors?: Array<{ path: string[]; message: string }> } } | undefined)?.details?.errors ?? [];
  return Object.fromEntries(errors.map((item) => [item.path.join('.'), item.message]));
}
