/**
 * A form's submissions: one column per field of its versions (removed
 * fields marked "(removed)"; shown, hidden and ordered per user), sort by
 * header, search, status / language / assignee / date filters, a filter per
 * field type, pages, bulk read / archive / delete, CSV and XLSX export of
 * what the filters select, statistics, and one submission in a drawer
 * (`forms/:id/submissions/:submissionId`, the staff emails' link). Every
 * button follows the user's permissions (read, manage, export, delete).
 */
import * as React from 'react';

import { Badge, Box, Button, Checkbox, Link as DSLink, EmptyStateLayout, Field, Flex, SingleSelect, SingleSelectOption, Table, Tbody, Td, TextInput, Th, Thead, Tr, Typography, VisuallyHidden } from '@strapi/design-system';
import { ArrowLeft, CaretDown, CaretUp, Cross, Download, Filter, Layout } from '@strapi/icons';
import { Layouts, Page, useAuth, useFetchClient, useNotification, useRBAC } from '@strapi/strapi/admin';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';

import { ACTIONS, PLUGIN_ID, SUBMISSION_STATUSES } from '../../../shared/constants';
import { API, errorLines, formatDate, saveBlob, type Assignee, type FormAdmin, type SubmissionItem, type SubmissionList } from '../api';
import { activeFilters, arrange, columnsOf, nextSort, parseSearch, prefsKey, readPrefs, toSearch, withAnswerFilter, withoutFilter, writePrefs, type Column, type ColumnPrefs, type TableQuery } from '../lib/table';
import { Detail } from '../submissions/Detail';
import { Stats } from '../submissions/Stats';
import { ColumnsDialog, columnLabel, FieldFilters } from '../submissions/TableTools';
import { useT } from '../utils/i18n';

const HOME = `/plugins/${PLUGIN_ID}`;
const STATUS_VARIANT: Record<string, 'secondary' | 'neutral' | 'danger' | 'warning'> = { new: 'secondary', read: 'neutral', archived: 'neutral', spam: 'danger', pending_payment: 'warning' };

export const SubmissionsPage = () => {
  const { id, submissionId } = useParams();
  const navigate = useNavigate();
  const { t } = useT();
  const { get, post } = useFetchClient();
  const { toggleNotification } = useNotification();
  const userId = useAuth('FormsSubmissions', (state) => state.user?.id);
  const { allowedActions } = useRBAC({
    read: [{ action: ACTIONS.read, subject: null }],
    update: [{ action: ACTIONS.update, subject: null }],
    export: [{ action: ACTIONS.export, subject: null }],
    delete: [{ action: ACTIONS.delete, subject: null }],
    manage: [{ action: ACTIONS.manage, subject: null }],
  });
  const [params, setParams] = useSearchParams();
  const query = React.useMemo(() => parseSearch(params), [params]);
  const search = toSearch(query);
  const setQuery = (next: TableQuery) => setParams(new URLSearchParams(toSearch(next)), { replace: true });

  const [form, setForm] = React.useState<FormAdmin | null>(null);
  const [list, setList] = React.useState<SubmissionList | null>(null);
  const [failed, setFailed] = React.useState(false);
  const [assignees, setAssignees] = React.useState<Assignee[]>([]);
  const [reload, setReload] = React.useState(0);
  const [selected, setSelected] = React.useState<Set<string>>(new Set());
  const [text, setText] = React.useState(query.q ?? '');
  const [showFilters, setShowFilters] = React.useState(Boolean(query.answers && Object.keys(query.answers).length));
  const [showStats, setShowStats] = React.useState(false);
  const [columnsOpen, setColumnsOpen] = React.useState(false);
  const [prefs, setPrefs] = React.useState<ColumnPrefs | null>(null);
  const [busy, setBusy] = React.useState(false);
  const key = prefsKey(id ?? '', userId);

  React.useEffect(() => setPrefs(readPrefs(window.localStorage, key)), [key]);
  React.useEffect(() => setText(query.q ?? ''), [query.q]);

  React.useEffect(() => {
    get<{ data: FormAdmin }>(`${API}/forms/${id}`)
      .then(({ data }) => setForm(data.data))
      .catch(() => setFailed(true));
    get<{ data: Assignee[] }>(`${API}/forms/${id}/assignees`)
      .then(({ data }) => setAssignees(data.data))
      .catch(() => setAssignees([]));
  }, [get, id]);

  React.useEffect(() => {
    let live = true;
    get<SubmissionList>(`${API}/forms/${id}/submissions?${search}`)
      .then(({ data }) => {
        if (!live) return;
        setList(data);
        setSelected((current) => new Set([...current].filter((item) => data.data.some((row) => row.id === item))));
      })
      .catch((failure) => {
        if (!live) return;
        if (list) toggleNotification({ type: 'danger', message: errorLines(failure).join(' · ') });
        else setFailed(true);
      });
    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [get, id, search, reload]);

  const fields = list?.meta.fields ?? [];
  const columns = React.useMemo(() => arrange(columnsOf(fields), prefs), [fields, prefs]);
  const visible = columns.filter((column) => column.visible);
  const savePrefs = (next: ColumnPrefs) => {
    const value = next.order.length || next.hidden.length || next.shown.length ? next : null;
    setPrefs(value);
    if (value) writePrefs(window.localStorage, key, value);
    else window.localStorage.removeItem(key);
  };

  if (failed) return <Page.Error />;
  if (!list || !form) return <Page.Loading />;

  const { pagination } = list.meta;
  const page = Number(query.page ?? 1);
  const base = `${HOME}/forms/${id}/submissions`;
  const open = (row: SubmissionItem) => navigate(`${base}/${row.id}?${params.toString()}`);
  const allSelected = list.data.length > 0 && list.data.every((row) => selected.has(row.id));
  const someSelected = selected.size > 0;

  async function exportAs(format: 'csv' | 'xlsx') {
    try {
      const filters = new URLSearchParams(toSearch(query, { forExport: true }));
      filters.set('format', format);
      const { data } = await get<Blob>(`${API}/forms/${id}/submissions/export?${filters}`, { responseType: 'blob' });
      saveBlob(data, `${form!.slug}-${new Date().toISOString().slice(0, 10)}.${format}`);
    } catch (failure) {
      toggleNotification({ type: 'danger', message: errorLines(failure).join(' · ') });
    }
  }

  async function bulk(body: { action: 'status' | 'delete'; submissionStatus?: string }) {
    if (body.action === 'delete' && !window.confirm(t('bulk.deleteConfirm', 'Delete {n} submission(s) and their files for good?', { n: selected.size }))) return;
    setBusy(true);
    try {
      const { data } = await post<{ data: { count: number } }>(`${API}/forms/${id}/submissions/bulk`, { ids: [...selected], ...body });
      toggleNotification({ type: 'success', message: t('bulk.done', '{n} submission(s) updated', { n: data.data.count }) });
      setSelected(new Set());
      setReload((n) => n + 1);
    } catch (failure) {
      toggleNotification({ type: 'danger', message: errorLines(failure).join(' · ') });
    } finally {
      setBusy(false);
    }
  }

  const cell = (row: SubmissionItem, column: Column) => {
    switch (column.id) {
      case 'createdAt':
        return formatDate(row.createdAt);
      case 'submissionStatus':
        return <Badge variant={STATUS_VARIANT[row.submissionStatus] ?? 'neutral'}>{t(`submission.${row.submissionStatus}`, row.submissionStatus)}</Badge>;
      case 'email':
        return row.email ?? '—';
      case 'language':
        return row.language?.toUpperCase() ?? '—';
      case 'version':
        return `v${row.version}`;
      case 'assignee':
        return row.assignee?.name ?? '—';
      default: {
        const value = row.cells?.[column.id.slice('field:'.length)];
        return value ? value : '—';
      }
    }
  };

  const chips = activeFilters(query, fields);
  const chipLabel = (chip: { key: string; label: string; value: string }) => {
    if (chip.key === 'submissionStatus') return `${t('filters.status', 'Status')}: ${chip.value === 'all' ? t('filters.allStatuses', 'all, spam included') : t(`submission.${chip.value}`, chip.value)}`;
    if (chip.key === 'assignee') return `${t('filters.assignee', 'Assigned to')}: ${chip.value === 'me' ? t('filters.me', 'me') : chip.value === 'none' ? t('detail.nobody', 'Nobody') : (assignees.find((user) => String(user.id) === chip.value)?.name ?? chip.value)}`;
    const names: Record<string, string> = { language: t('filters.language', 'Language'), version: t('filters.version', 'Version'), from: t('filters.from', 'From'), to: t('filters.to', 'To') };
    return `${names[chip.key] ?? chip.label}: ${chip.value}`;
  };

  return (
    <Page.Main>
      <Page.Title>{t('submissions.title', 'Submissions: {name}', { name: form.name })}</Page.Title>
      <Layouts.Header
        title={t('submissions.title', 'Submissions: {name}', { name: form.name })}
        subtitle={t('submissions.count', '{n} found', { n: pagination.total }) + (list.meta.truncated ? ` · ${t('submissions.truncated', 'answer filters and sorts scan the newest 5000 only')}` : '')}
        navigationAction={<DSLink tag={Link} to={`${HOME}/forms/${id}`} startIcon={<ArrowLeft />}>{t('submissions.back', 'The form')}</DSLink>}
        primaryAction={
          <Flex gap={2}>
            <Button variant="tertiary" onClick={() => setShowStats(!showStats)} aria-expanded={showStats}>{t('submissions.stats', 'Statistics')}</Button>
            {allowedActions.canExport && (
              <>
                <Button variant="secondary" startIcon={<Download />} onClick={() => void exportAs('csv')} data-testid="export-csv">CSV</Button>
                <Button variant="secondary" startIcon={<Download />} onClick={() => void exportAs('xlsx')} data-testid="export-xlsx">XLSX</Button>
              </>
            )}
          </Flex>
        }
      />
      <Layouts.Content>
        {showStats && (
          <Box paddingBottom={4}>
            <Box background="neutral0" padding={4} hasRadius shadow="tableShadow">
              <Stats formId={id!} reload={reload} />
            </Box>
          </Box>
        )}
        <Flex gap={2} paddingBottom={3} alignItems="flex-end" wrap="wrap" role="search">
          <form
            onSubmit={(event) => {
              event.preventDefault();
              setQuery({ ...query, q: text || undefined, page: '1' });
            }}
          >
            <Field.Root name="q" width="260px">
              <Field.Label>{t('filters.search', 'Search the answers')}</Field.Label>
              <TextInput value={text} onChange={(event: React.ChangeEvent<HTMLInputElement>) => setText(event.target.value)} onBlur={() => text !== (query.q ?? '') && setQuery({ ...query, q: text || undefined, page: '1' })} data-testid="submissions-search" />
            </Field.Root>
          </form>
          <Field.Root name="submissionStatus" width="180px">
            <Field.Label>{t('filters.status', 'Status')}</Field.Label>
            <SingleSelect value={query.submissionStatus ?? ''} onChange={(value: string | number) => setQuery({ ...query, submissionStatus: String(value) || undefined, page: '1' })}>
              <SingleSelectOption value="">{t('filters.notSpam', 'All but spam')}</SingleSelectOption>
              {SUBMISSION_STATUSES.map((status) => (
                <SingleSelectOption key={status} value={status}>{t(`submission.${status}`, status)}</SingleSelectOption>
              ))}
              <SingleSelectOption value="all">{t('filters.allStatuses', 'all, spam included')}</SingleSelectOption>
            </SingleSelect>
          </Field.Root>
          {form.definition.locales.length > 1 && (
            <Field.Root name="language" width="140px">
              <Field.Label>{t('filters.language', 'Language')}</Field.Label>
              <SingleSelect value={query.language ?? ''} onChange={(value: string | number) => setQuery({ ...query, language: String(value) || undefined, page: '1' })}>
                <SingleSelectOption value="">{t('list.all', 'All')}</SingleSelectOption>
                {form.definition.locales.map((code) => (
                  <SingleSelectOption key={code} value={code}>{code.toUpperCase()}</SingleSelectOption>
                ))}
              </SingleSelect>
            </Field.Root>
          )}
          <Field.Root name="assignee" width="180px">
            <Field.Label>{t('filters.assignee', 'Assigned to')}</Field.Label>
            <SingleSelect value={query.assignee ?? ''} onChange={(value: string | number) => setQuery({ ...query, assignee: String(value) || undefined, page: '1' })}>
              <SingleSelectOption value="">{t('list.all', 'All')}</SingleSelectOption>
              <SingleSelectOption value="me">{t('filters.me', 'me')}</SingleSelectOption>
              <SingleSelectOption value="none">{t('detail.nobody', 'Nobody')}</SingleSelectOption>
              {assignees.map((user) => (
                <SingleSelectOption key={user.id} value={String(user.id)}>{user.name}</SingleSelectOption>
              ))}
            </SingleSelect>
          </Field.Root>
          <Field.Root name="from" width="160px">
            <Field.Label>{t('filters.from', 'From')}</Field.Label>
            <TextInput type="date" value={query.from ?? ''} onChange={(event: React.ChangeEvent<HTMLInputElement>) => setQuery({ ...query, from: event.target.value || undefined, page: '1' })} />
          </Field.Root>
          <Field.Root name="to" width="160px">
            <Field.Label>{t('filters.to', 'To')}</Field.Label>
            <TextInput type="date" value={query.to ?? ''} onChange={(event: React.ChangeEvent<HTMLInputElement>) => setQuery({ ...query, to: event.target.value || undefined, page: '1' })} />
          </Field.Root>
          <Button variant={showFilters ? 'secondary' : 'tertiary'} startIcon={<Filter />} onClick={() => setShowFilters(!showFilters)} aria-expanded={showFilters}>
            {t('filters.byField', 'Filter by answer')}
          </Button>
          <Button variant="tertiary" startIcon={<Layout />} onClick={() => setColumnsOpen(true)} data-testid="columns-button">
            {t('columns.title', 'Columns')}
          </Button>
        </Flex>
        {showFilters && (
          <Box paddingBottom={3}>
            <Box background="neutral0" padding={4} hasRadius shadow="tableShadow">
              <FieldFilters fields={fields} query={query} onChange={(path, value) => setQuery(withAnswerFilter(query, path, value))} />
            </Box>
          </Box>
        )}
        {chips.length > 0 && (
          <Flex gap={2} paddingBottom={3} wrap="wrap" aria-label={t('filters.active', 'Active filters')}>
            {chips.map((chip) => (
              <Button key={chip.key} size="S" variant="secondary" endIcon={<Cross />} onClick={() => setQuery(withoutFilter(query, chip.key))} aria-label={t('filters.remove', 'Remove the filter {name}', { name: chipLabel(chip) })}>
                {chipLabel(chip)}
              </Button>
            ))}
            <Button size="S" variant="tertiary" onClick={() => setQuery({ sort: query.sort, pageSize: query.pageSize })}>{t('list.clear', 'Clear filters')}</Button>
          </Flex>
        )}
        {someSelected && (allowedActions.canUpdate || allowedActions.canDelete) && (
          <Flex gap={2} paddingBottom={3} role="toolbar" aria-label={t('bulk.label', 'Selected submissions')} data-testid="bulk-bar">
            <Typography fontWeight="semiBold">{t('bulk.selected', '{n} selected', { n: selected.size })}</Typography>
            {allowedActions.canUpdate && <Button size="S" variant="secondary" disabled={busy} onClick={() => void bulk({ action: 'status', submissionStatus: 'read' })}>{t('bulk.read', 'Mark as read')}</Button>}
            {allowedActions.canUpdate && <Button size="S" variant="secondary" disabled={busy} onClick={() => void bulk({ action: 'status', submissionStatus: 'new' })}>{t('bulk.unread', 'Mark as new')}</Button>}
            {allowedActions.canUpdate && <Button size="S" variant="secondary" disabled={busy} onClick={() => void bulk({ action: 'status', submissionStatus: 'archived' })}>{t('bulk.archive', 'Archive')}</Button>}
            {allowedActions.canDelete && <Button size="S" variant="danger-light" disabled={busy} onClick={() => void bulk({ action: 'delete' })}>{t('bulk.delete', 'Delete')}</Button>}
            <Button size="S" variant="tertiary" onClick={() => setSelected(new Set())}>{t('bulk.clear', 'Clear the selection')}</Button>
          </Flex>
        )}
        {list.data.length === 0 ? (
          <EmptyStateLayout content={chips.length || query.q ? t('submissions.noMatch', 'No submission matches these filters.') : t('submissions.empty', 'No submissions yet.')} />
        ) : (
          <Box style={{ overflowX: 'auto' }}>
            <Table colCount={visible.length + 1} rowCount={list.data.length + 1} data-testid="submissions-table">
              <Thead>
                <Tr>
                  <Th>
                    <Checkbox
                      aria-label={t('bulk.selectAll', 'Select every submission of this page')}
                      checked={allSelected ? true : someSelected ? 'indeterminate' : false}
                      onCheckedChange={(checked: boolean | 'indeterminate') => setSelected(checked === true ? new Set(list.data.map((row) => row.id)) : new Set())}
                    />
                  </Th>
                  {visible.map((column) => {
                    const sorted = column.sort && (query.sort === column.sort.asc ? 'ascending' : query.sort === column.sort.desc || (!query.sort && column.id === 'createdAt') ? 'descending' : undefined);
                    return (
                      <Th key={column.id} aria-sort={sorted ?? 'none'}>
                        {column.sort ? (
                          <button
                            type="button"
                            onClick={() => setQuery({ ...query, sort: nextSort(column, query.sort ?? 'createdAt:desc'), page: '1' })}
                            style={{ background: 'none', border: 0, padding: 0, cursor: 'pointer', display: 'flex', alignItems: 'center', gap: 4 }}
                          >
                            <Typography variant="sigma" textColor={column.removed ? 'neutral500' : undefined}>{columnLabel(t, column)}</Typography>
                            {sorted === 'ascending' && <CaretUp aria-hidden width="1rem" />}
                            {sorted === 'descending' && <CaretDown aria-hidden width="1rem" />}
                          </button>
                        ) : (
                          <Typography variant="sigma" textColor={column.removed ? 'neutral500' : undefined}>{columnLabel(t, column)}</Typography>
                        )}
                      </Th>
                    );
                  })}
                </Tr>
              </Thead>
              <Tbody>
                {list.data.map((row) => (
                  <Tr key={row.id} aria-selected={row.id === submissionId} style={{ background: row.id === submissionId ? '#f0f0ff' : undefined, fontWeight: row.submissionStatus === 'new' ? 600 : undefined }} data-testid={`submission-row-${row.id}`}>
                    <Td>
                      <Checkbox
                        aria-label={t('bulk.select', 'Select the submission of {date}', { date: formatDate(row.createdAt) })}
                        checked={selected.has(row.id)}
                        onCheckedChange={(checked: boolean | 'indeterminate') =>
                          setSelected((current) => {
                            const next = new Set(current);
                            if (checked === true) next.add(row.id);
                            else next.delete(row.id);
                            return next;
                          })
                        }
                      />
                    </Td>
                    {visible.map((column, index) => (
                      <Td key={column.id} style={{ maxWidth: 280 }}>
                        {index === 0 ? (
                          <Link to={`${base}/${row.id}?${params.toString()}`} onClick={(event) => { event.preventDefault(); open(row); }} style={{ color: '#4945ff', textDecoration: 'none' }}>
                            <Typography ellipsis textColor="primary600">{cell(row, column)}</Typography>
                          </Link>
                        ) : typeof cell(row, column) === 'string' ? (
                          <Typography ellipsis title={String(cell(row, column))}>{cell(row, column)}</Typography>
                        ) : (
                          cell(row, column)
                        )}
                      </Td>
                    ))}
                  </Tr>
                ))}
              </Tbody>
            </Table>
          </Box>
        )}
        <Flex gap={3} paddingTop={4} justifyContent="space-between" wrap="wrap">
          <Flex gap={2}>
            <SingleSelect aria-label={t('pages.size', 'Rows per page')} size="S" value={query.pageSize ?? '25'} onChange={(value: string | number) => setQuery({ ...query, pageSize: String(value), page: '1' })}>
              {['10', '25', '50', '100'].map((size) => (
                <SingleSelectOption key={size} value={size}>{size}</SingleSelectOption>
              ))}
            </SingleSelect>
            <Typography variant="pi" textColor="neutral600">{t('pages.rows', 'rows per page')}</Typography>
          </Flex>
          <Flex gap={2} tag="nav" aria-label={t('pages.label', 'Pages')}>
            <Button size="S" variant="tertiary" disabled={page <= 1} onClick={() => setQuery({ ...query, page: String(page - 1) })}>{t('common.previous', 'Previous')}</Button>
            <Typography variant="pi" aria-live="polite">{t('pages.of', 'Page {page} of {count}', { page, count: Math.max(1, pagination.pageCount) })}</Typography>
            <Button size="S" variant="tertiary" disabled={page >= pagination.pageCount} onClick={() => setQuery({ ...query, page: String(page + 1) })}>{t('common.next', 'Next')}</Button>
          </Flex>
        </Flex>
        <VisuallyHidden aria-live="polite">{t('submissions.count', '{n} found', { n: pagination.total })}</VisuallyHidden>
        <ColumnsDialog open={columnsOpen} onOpenChange={setColumnsOpen} columns={columns} onChange={savePrefs} />
        {submissionId && (
          <Detail
            id={submissionId}
            formName={form.name}
            assignees={assignees}
            can={{ update: Boolean(allowedActions.canUpdate), delete: Boolean(allowedActions.canDelete) }}
            onClose={() => navigate(`${base}?${params.toString()}`)}
            onChange={() => setReload((n) => n + 1)}
          />
        )}
      </Layouts.Content>
    </Page.Main>
  );
};
