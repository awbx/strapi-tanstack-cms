/**
 * The submissions screens' requests on the admin's own data layer (the RTK
 * Query `adminApi`, as lib/formsApi.ts): lists, one submission, statistics
 * and form versions cached between the table and the submission page,
 * deduplicated, and refetched after a change (status, assignee, note,
 * bulk action, delete). Files and exports stay on useFetchClient (blobs).
 */
import { adminApi } from '@strapi/strapi/admin';

import { API, type FormAdmin, type Stats, type SubmissionDetail, type SubmissionList } from '../api';

const LIST = 'FormsPluginSubmissionList' as const;
const ONE = 'FormsPluginSubmission' as const;
const STATS = 'FormsPluginStats' as const;

/** A list's tag: every page and filter of one form's table. */
const listTag = (formId: string) => ({ type: LIST, id: formId });

const submissionsApi = adminApi.enhanceEndpoints({ addTagTypes: [LIST, ONE, STATS] }).injectEndpoints({
  endpoints: (build) => ({
    /** One page of a form's table; `search` is the list route's query string (lib/table `toSearch`). */
    formsPluginSubmissions: build.query<SubmissionList, { formId: string; search: string }>({
      query: ({ formId, search }) => `${API}/forms/${formId}/submissions?${search}`,
      providesTags: (_result, _error, { formId }) => [listTag(formId)],
    }),
    /** One submission. Opening a new one marks it read on the server: the form's tables refetch then. */
    formsPluginSubmission: build.query<SubmissionDetail, string>({
      query: (id) => `${API}/submissions/${id}`,
      transformResponse: (response: { data: SubmissionDetail }) => response.data,
      providesTags: (_result, _error, id) => [{ type: ONE, id }],
      async onQueryStarted(id, { dispatch, getState, queryFulfilled }) {
        try {
          const { data } = await queryFulfilled;
          // A cached table showing it with another status (new, now read) is stale, and so are the statistics.
          const queries = (getState() as { adminApi?: { queries?: Record<string, { endpointName?: string; data?: unknown } | undefined> } }).adminApi?.queries ?? {};
          const stale = Object.values(queries).some(
            (entry) => entry?.endpointName === 'formsPluginSubmissions' && (entry.data as SubmissionList | undefined)?.data.some((row) => row.id === id && row.submissionStatus !== data.submissionStatus),
          );
          if (stale) dispatch(submissionsApi.util.invalidateTags([listTag(String(data.form.id)), { type: STATS, id: String(data.form.id) }]));
        } catch {
          // The page shows the error.
        }
      },
    }),
    formsPluginSubmissionStats: build.query<Stats, { formId: string; days: number }>({
      query: ({ formId, days }) => `${API}/forms/${formId}/stats?days=${days}`,
      transformResponse: (response: { data: Stats }) => response.data,
      providesTags: (_result, _error, { formId }) => [{ type: STATS, id: formId }],
    }),
    /** A published version's definition: versions never change, kept for the session. */
    formsPluginVersionDefinition: build.query<FormAdmin['definition'], { formId: string; version: number }>({
      query: ({ formId, version }) => `${API}/forms/${formId}/versions/${version}`,
      transformResponse: (response: { data: { definition: FormAdmin['definition'] } }) => response.data.definition,
      keepUnusedDataFor: 3600,
    }),
    formsPluginUpdateSubmission: build.mutation<SubmissionDetail, { id: string; formId: string; body: Record<string, unknown> }>({
      query: ({ id, body }) => ({ url: `${API}/submissions/${id}`, method: 'PUT', data: body }),
      transformResponse: (response: { data: SubmissionDetail }) => response.data,
      async onQueryStarted({ id }, { dispatch, queryFulfilled }) {
        try {
          const { data } = await queryFulfilled;
          dispatch(submissionsApi.util.upsertQueryData('formsPluginSubmission', id, data));
        } catch {
          // The caller shows the error.
        }
      },
      invalidatesTags: (_result, error, { formId }) => (error ? [] : [listTag(formId), { type: STATS, id: formId }]),
    }),
    formsPluginDeleteSubmission: build.mutation<unknown, { id: string; formId: string }>({
      query: ({ id }) => ({ url: `${API}/submissions/${id}`, method: 'DELETE' }),
      invalidatesTags: (_result, error, { formId }) => (error ? [] : [listTag(formId), { type: STATS, id: formId }]),
    }),
    formsPluginBulkSubmissions: build.mutation<{ data: { count: number } }, { formId: string; ids: string[]; action: 'status' | 'delete'; submissionStatus?: string }>({
      query: ({ formId, ...body }) => ({ url: `${API}/forms/${formId}/submissions/bulk`, method: 'POST', data: body }),
      invalidatesTags: (_result, error, { formId, ids }) => (error ? [] : [listTag(formId), { type: STATS, id: formId }, ...ids.map((id) => ({ type: ONE, id }))]),
    }),
  }),
  overrideExisting: false,
});

export const {
  useFormsPluginSubmissionsQuery,
  useLazyFormsPluginSubmissionsQuery,
  useFormsPluginSubmissionQuery,
  useFormsPluginSubmissionStatsQuery,
  useFormsPluginVersionDefinitionQuery,
  useFormsPluginUpdateSubmissionMutation,
  useFormsPluginDeleteSubmissionMutation,
  useFormsPluginBulkSubmissionsMutation,
} = submissionsApi;
