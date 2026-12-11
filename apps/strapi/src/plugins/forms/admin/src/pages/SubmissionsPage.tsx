/**
 * A form's submissions (basic, phase 1): status filter, search, pages,
 * CSV / XLSX export of what the filters select, and one submission's
 * answers, files (downloads), status and notes. The full table (columns per
 * field, filters per type, bulk actions, statistics) replaces it in phase 2.
 */
import * as React from 'react';

import { Badge, Box, Button, Field, Flex, SingleSelect, SingleSelectOption, Table, Tbody, Td, Textarea, TextInput, Th, Thead, Tr, Typography } from '@strapi/design-system';
import { Download } from '@strapi/icons';
import { Layouts, Page, Pagination, useFetchClient, useNotification, useQueryParams, useRBAC } from '@strapi/strapi/admin';
import { Link, useNavigate, useParams } from 'react-router-dom';

import { ACTIONS, PLUGIN_ID, SUBMISSION_STATUSES } from '../../../shared/constants';
import { errorLines, formatDate, saveBlob, type SubmissionDetail, type SubmissionList } from '../api';

type Query = { page?: string; pageSize?: string; submissionStatus?: string; q?: string };

function Detail({ id, onChange }: { id: string; onChange: () => void }) {
  const { get, put } = useFetchClient();
  const { toggleNotification } = useNotification();
  const { allowedActions } = useRBAC({ update: [{ action: ACTIONS.update, subject: null }] });
  const [detail, setDetail] = React.useState<SubmissionDetail | null>(null);
  const [note, setNote] = React.useState('');

  React.useEffect(() => {
    setDetail(null);
    get<{ data: SubmissionDetail }>(`/${PLUGIN_ID}/submissions/${id}`)
      .then(({ data }) => setDetail(data.data))
      .catch((failure) => toggleNotification({ type: 'danger', message: errorLines(failure).join(' · ') }));
  }, [get, id, toggleNotification]);

  async function update(body: Record<string, unknown>) {
    try {
      const { data } = await put<{ data: SubmissionDetail }>(`/${PLUGIN_ID}/submissions/${id}`, body);
      setDetail(data.data);
      setNote('');
      onChange();
    } catch (failure) {
      toggleNotification({ type: 'danger', message: errorLines(failure).join(' · ') });
    }
  }

  async function download(file: SubmissionDetail['files'][number]) {
    try {
      const { data } = await get<Blob>(`/${PLUGIN_ID}/files/${file.ref}`, { responseType: 'blob' });
      saveBlob(data, file.name);
    } catch (failure) {
      toggleNotification({ type: 'danger', message: errorLines(failure).join(' · ') });
    }
  }

  if (!detail) return <Typography>Loading…</Typography>;
  return (
    <Flex direction="column" alignItems="stretch" gap={3}>
      <Typography variant="delta">Submission {detail.id}</Typography>
      <Typography variant="pi" textColor="neutral600">
        {formatDate(detail.createdAt)} · {detail.language ?? '—'} · version {detail.version}
        {detail.sourcePage ? ` · from ${detail.sourcePage}` : ''}
      </Typography>
      {detail.summary.map((row) => (
        <Box key={row.path}>
          <Typography variant="sigma" textColor="neutral600">{row.label}</Typography>
          <Typography tag="p" style={{ whiteSpace: 'pre-wrap' }}>{row.text || '—'}</Typography>
        </Box>
      ))}
      {detail.files.length > 0 && (
        <Flex direction="column" alignItems="flex-start" gap={1}>
          <Typography variant="sigma" textColor="neutral600">Files</Typography>
          {detail.files.map((file) => (
            <Button key={file.ref} variant="tertiary" size="S" startIcon={<Download />} onClick={() => void download(file)}>
              {file.name} ({Math.ceil(file.size / 1024)} KB)
            </Button>
          ))}
        </Flex>
      )}
      {allowedActions.canUpdate && (
        <Field.Root name="submissionStatus">
          <Field.Label>Status</Field.Label>
          <SingleSelect value={detail.submissionStatus} onChange={(value: string | number) => void update({ submissionStatus: String(value) })}>
            {SUBMISSION_STATUSES.map((status) => (
              <SingleSelectOption key={status} value={status}>{status}</SingleSelectOption>
            ))}
          </SingleSelect>
        </Field.Root>
      )}
      <Typography variant="sigma" textColor="neutral600">Notes</Typography>
      {detail.notes.map((item) => (
        <Typography key={item.at} tag="p" variant="pi">
          {formatDate(item.at)}, {item.author}: {item.text}
        </Typography>
      ))}
      {allowedActions.canUpdate && (
        <Flex gap={2} alignItems="flex-end">
          <Textarea name="note" value={note} onChange={(event: React.ChangeEvent<HTMLTextAreaElement>) => setNote(event.target.value)} />
          <Button variant="secondary" disabled={!note.trim()} onClick={() => void update({ note })}>Add note</Button>
        </Flex>
      )}
    </Flex>
  );
}

export const SubmissionsPage = () => {
  const { id, submissionId } = useParams();
  const navigate = useNavigate();
  const { get } = useFetchClient();
  const { toggleNotification } = useNotification();
  const { allowedActions } = useRBAC({ export: [{ action: ACTIONS.export, subject: null }] });
  const [{ query }, setQuery] = useQueryParams<Query>();
  const [list, setList] = React.useState<SubmissionList | null>(null);
  const [error, setError] = React.useState(false);
  const [search, setSearch] = React.useState(query.q ?? '');
  const [reload, setReload] = React.useState(0);

  const params = new URLSearchParams(Object.entries({ page: query.page ?? '1', pageSize: query.pageSize ?? '25', submissionStatus: query.submissionStatus, q: query.q }).filter((entry): entry is [string, string] => Boolean(entry[1]))).toString();

  React.useEffect(() => {
    get<SubmissionList>(`/${PLUGIN_ID}/forms/${id}/submissions?${params}`)
      .then(({ data }) => setList(data))
      .catch(() => setError(true));
  }, [get, id, params, reload]);

  async function exportAs(format: 'csv' | 'xlsx') {
    try {
      const filters = new URLSearchParams(params);
      filters.delete('page');
      filters.delete('pageSize');
      filters.set('format', format);
      const { data } = await get<Blob>(`/${PLUGIN_ID}/forms/${id}/submissions/export?${filters}`, { responseType: 'blob' });
      saveBlob(data, `submissions-${new Date().toISOString().slice(0, 10)}.${format}`);
    } catch (failure) {
      toggleNotification({ type: 'danger', message: errorLines(failure).join(' · ') });
    }
  }

  if (error) return <Page.Error />;
  if (!list) return <Page.Loading />;
  const base = `/plugins/${PLUGIN_ID}/forms/${id}/submissions`;

  return (
    <Page.Main>
      <Page.Title>Submissions</Page.Title>
      <Layouts.Header
        title="Submissions"
        subtitle={`${list.meta.pagination.total} found`}
        navigationAction={<Link to={`/plugins/${PLUGIN_ID}/forms/${id}`}>Form</Link>}
        primaryAction={
          allowedActions.canExport ? (
            <Flex gap={2}>
              <Button variant="secondary" startIcon={<Download />} onClick={() => void exportAs('csv')}>CSV</Button>
              <Button variant="secondary" startIcon={<Download />} onClick={() => void exportAs('xlsx')}>XLSX</Button>
            </Flex>
          ) : undefined
        }
      />
      <Layouts.Content>
        <Flex gap={2} paddingBottom={4} alignItems="flex-end">
          <Field.Root name="q">
            <Field.Label>Search</Field.Label>
            <TextInput
              value={search}
              onChange={(event: React.ChangeEvent<HTMLInputElement>) => setSearch(event.target.value)}
              onKeyDown={(event: React.KeyboardEvent) => event.key === 'Enter' && setQuery({ q: search || undefined, page: '1' } as Query)}
            />
          </Field.Root>
          <Field.Root name="status">
            <Field.Label>Status</Field.Label>
            <SingleSelect value={query.submissionStatus ?? ''} onChange={(value: string | number) => setQuery({ submissionStatus: String(value) || undefined, page: '1' } as Query)}>
              <SingleSelectOption value="">All but spam</SingleSelectOption>
              {[...SUBMISSION_STATUSES, 'all'].map((status) => (
                <SingleSelectOption key={status} value={status}>{status}</SingleSelectOption>
              ))}
            </SingleSelect>
          </Field.Root>
        </Flex>
        <Flex gap={4} alignItems="flex-start">
          <Box flex="1">
            <Table colCount={4} rowCount={list.data.length + 1}>
              <Thead>
                <Tr>
                  <Th><Typography variant="sigma">Received</Typography></Th>
                  <Th><Typography variant="sigma">Status</Typography></Th>
                  <Th><Typography variant="sigma">Answers</Typography></Th>
                  <Th><Typography variant="sigma">Assignee</Typography></Th>
                </Tr>
              </Thead>
              <Tbody>
                {list.data.map((row) => (
                  <Tr key={row.id} onClick={() => navigate(`${base}/${row.id}?${params}`)} style={{ cursor: 'pointer' }} aria-selected={row.id === submissionId}>
                    <Td><Typography>{formatDate(row.createdAt)}</Typography></Td>
                    <Td><Badge>{row.submissionStatus}</Badge></Td>
                    <Td>
                      <Typography ellipsis>{row.preview.map((answer) => answer.text).join(' · ') || row.email || '—'}</Typography>
                    </Td>
                    <Td><Typography>{row.assignee?.name ?? '—'}</Typography></Td>
                  </Tr>
                ))}
              </Tbody>
            </Table>
            <Pagination.Root pageCount={list.meta.pagination.pageCount} total={list.meta.pagination.total}>
              <Pagination.PageSize />
              <Pagination.Links />
            </Pagination.Root>
          </Box>
          {submissionId && (
            <Box width="40%" background="neutral0" padding={4} hasRadius shadow="tableShadow">
              <Detail id={submissionId} onChange={() => setReload((n) => n + 1)} />
            </Box>
          )}
        </Flex>
      </Layouts.Content>
    </Page.Main>
  );
};
