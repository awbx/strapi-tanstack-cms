/**
 * A form's submissions, as the Content Manager's list view: the header
 * (form name, count, Export menu, back), the actions row (search as you
 * type, Filters popover and tags, the statistics toggle, view settings),
 * the table (sortable headers, selection with bulk actions, a status badge,
 * each answer drawn for its type, a row opens the submission) and Strapi's
 * pagination. Everything is filtered, sorted and paged on the server; the
 * query lives in the URL so the submission page can step through the same
 * list. Statistics load only when opened.
 */
import * as React from 'react';

import { Box, Button, Dialog, EmptyStateLayout, Flex, Loader, Menu, Th, Tooltip, Typography, VisuallyHidden } from '@strapi/design-system';
import { CaretDown, ChartPie, Download, Trash } from '@strapi/icons';
import { EmptyDocuments } from '@strapi/icons/symbols';
import { BackButton, ConfirmDialog, Layouts, Page, Pagination, Table, useAuth, useFetchClient, useNotification, useTable } from '@strapi/strapi/admin';
import { useNavigate, useParams, useSearchParams } from 'react-router-dom';

import { API, errorLines, saveBlob, type SubmissionItem, type SubmissionList } from '../api';
import { activeFilters, arrange, columnsOf, nextSort, parseSearch, prefsKey, readPrefs, toSearch, writePrefs, type Column, type ColumnPrefs, type TableField, type TableQuery } from '../lib/table';
import { useT } from '../utils/i18n';
import { SubmissionRow } from './Cells';
import { FiltersTrigger, FilterTags } from './Filters';
import { SearchBox } from './Search';
import { HOME, listApi, listPath, useCan, useForm, useStableT, type Can } from './shared';
import { columnLabel, ViewSettings } from './TableTools';
import { invalidate, useRequest } from './useRequest';

type StatsComponent = (typeof import('./Stats'))['default'];

/** The statistics panel's code, loaded the first time it is opened (its own chunk). */
function useStatsComponent(open: boolean): StatsComponent | null {
  const [component, setComponent] = React.useState<StatsComponent | null>(null);
  React.useEffect(() => {
    if (!open || component) return;
    let live = true;
    void import('./Stats').then((module) => live && setComponent(() => module.default));
    return () => {
      live = false;
    };
  }, [open, component]);
  return component;
}

const NO_FIELDS: TableField[] = [];
const NO_ROWS: SubmissionItem[] = [];
const STATS_KEY = 'cms-forms:stats-open';

/** A sortable header as the Content Manager's: click or Enter cycles descending, ascending, default. */
function HeaderCell({ column, label, sort, onSort }: { column: Column; label: string; sort: string | undefined; onSort: (column: Column) => void }) {
  const { t } = useT();
  const direction = column.sort && (sort === column.sort.asc ? 'ascending' : sort === column.sort.desc || (!sort && column.id === 'createdAt') ? 'descending' : undefined);
  const text = (
    <Typography textColor={column.removed ? 'neutral500' : 'neutral600'} tag="span" variant="sigma">
      {label}
    </Typography>
  );
  // The design system's cells are grid cells: a header says it is one (aria-sort needs it).
  if (!column.sort) return <Th role="columnheader">{text}</Th>;
  return (
    <Th
      role="columnheader"
      aria-sort={direction}
      tabIndex={0}
      onClick={() => onSort(column)}
      onKeyDown={(event: React.KeyboardEvent) => {
        if (event.key === 'Enter' || event.key === ' ') {
          event.preventDefault();
          onSort(column);
        }
      }}
      style={{ cursor: 'pointer' }}
    >
      <Tooltip label={t('columns.sort', 'Sort on {name}', { name: label })}>
        <Flex gap={1}>
          {text}
          {direction && <CaretDown aria-hidden style={{ transform: direction === 'ascending' ? 'rotate(180deg)' : undefined }} />}
        </Flex>
      </Tooltip>
    </Th>
  );
}

/**
 * Clears the selection when the table shows other rows (page, filters,
 * sort), and drops the rows gone after a refresh (a bulk action, a change
 * in another tab) without losing the rest.
 */
function SelectionReset({ rows, search }: { rows: SubmissionItem[]; search: string }) {
  const selectRow = useTable('SelectionReset', (state) => state.selectRow);
  const selected = useTable('SelectionReset', (state) => state.selectedRows);
  // Strapi's table gives a new `selectRow` on every render: read it from a ref.
  const latest = React.useRef({ selected, selectRow });
  latest.current = { selected, selectRow };
  React.useEffect(() => latest.current.selectRow([]), [search]);
  React.useEffect(() => {
    const ids = new Set<string | number>(rows.map((row) => row.id));
    const kept = latest.current.selected.filter((row) => ids.has(row.id));
    if (kept.length !== latest.current.selected.length) latest.current.selectRow(kept);
  }, [rows]);
  return null;
}

/** The bulk actions of the selected rows, above the table. */
function BulkActions({ formId, can }: { formId: string; can: Can }) {
  const { t } = useT();
  const { post } = useFetchClient();
  const { toggleNotification } = useNotification();
  const selected = useTable('BulkActions', (state) => state.selectedRows);
  const selectRow = useTable('BulkActions', (state) => state.selectRow);
  const [busy, setBusy] = React.useState(false);
  const [confirm, setConfirm] = React.useState(false);
  if (selected.length === 0 || !(can.update || can.delete)) return null;

  async function run(body: { action: 'status' | 'delete'; submissionStatus?: string }) {
    setBusy(true);
    try {
      const { data } = await post<{ data: { count: number } }>(`${API}/forms/${formId}/submissions/bulk`, { ids: selected.map((row) => row.id), ...body });
      toggleNotification({ type: 'success', message: body.action === 'delete' ? t('bulk.deleted', '{n} submission(s) deleted', { n: data.data.count }) : t('bulk.done', '{n} submission(s) updated', { n: data.data.count }) });
      selectRow([]);
      invalidate(listApi(formId));
      invalidate(`${API}/forms/${formId}/stats`);
      invalidate(`${API}/submissions/`);
    } catch (failure) {
      toggleNotification({ type: 'danger', message: errorLines(failure).join(' · ') });
    } finally {
      setBusy(false);
      setConfirm(false);
    }
  }

  return (
    <Flex gap={2} paddingBottom={4} role="toolbar" aria-label={t('bulk.label', 'Selected submissions')} data-testid="bulk-bar">
      <Typography variant="omega" textColor="neutral500">
        {t('bulk.selected', '{n} selected', { n: selected.length })}
      </Typography>
      {can.update && (
        <>
          <Button size="S" variant="tertiary" disabled={busy} onClick={() => void run({ action: 'status', submissionStatus: 'read' })}>
            {t('bulk.read', 'Mark as read')}
          </Button>
          <Button size="S" variant="tertiary" disabled={busy} onClick={() => void run({ action: 'status', submissionStatus: 'new' })}>
            {t('bulk.unread', 'Mark as new')}
          </Button>
          <Button size="S" variant="tertiary" disabled={busy} onClick={() => void run({ action: 'status', submissionStatus: 'archived' })}>
            {t('bulk.archive', 'Archive')}
          </Button>
        </>
      )}
      {can.delete && (
        <Dialog.Root open={confirm} onOpenChange={setConfirm}>
          <Dialog.Trigger>
            <Button size="S" variant="danger-light" startIcon={<Trash />} disabled={busy}>
              {t('bulk.delete', 'Delete')}
            </Button>
          </Dialog.Trigger>
          <ConfirmDialog onConfirm={() => run({ action: 'delete' })}>{t('bulk.deleteConfirm', 'Delete {n} submission(s) and their files for good?', { n: selected.length })}</ConfirmDialog>
        </Dialog.Root>
      )}
    </Flex>
  );
}

function ExportMenu({ formId, slug, query }: { formId: string; slug: string; query: TableQuery }) {
  const { t } = useT();
  const { get } = useFetchClient();
  const { toggleNotification } = useNotification();
  const [busy, setBusy] = React.useState(false);
  async function exportAs(format: 'csv' | 'xlsx') {
    setBusy(true);
    try {
      const filters = new URLSearchParams(toSearch(query, { forExport: true }));
      filters.set('format', format);
      const { data } = await get<Blob>(`${API}/forms/${formId}/submissions/export?${filters}`, { responseType: 'blob' });
      saveBlob(data, `${slug}-${new Date().toISOString().slice(0, 10)}.${format}`);
    } catch (failure) {
      toggleNotification({ type: 'danger', message: errorLines(failure).join(' · ') });
    } finally {
      setBusy(false);
    }
  }
  return (
    <Menu.Root>
      <Menu.Trigger variant="secondary" startIcon={<Download />} endIcon={<CaretDown />} loading={busy} data-testid="export-menu">
        {t('export.title', 'Export')}
      </Menu.Trigger>
      <Menu.Content popoverPlacement="bottom-end">
        <Menu.Item onSelect={() => void exportAs('csv')} data-testid="export-csv">
          {t('export.csv', 'CSV (comma-separated)')}
        </Menu.Item>
        <Menu.Item onSelect={() => void exportAs('xlsx')} data-testid="export-xlsx">
          {t('export.xlsx', 'Excel (XLSX)')}
        </Menu.Item>
      </Menu.Content>
    </Menu.Root>
  );
}

export default function ListView() {
  const { id = '' } = useParams();
  const navigate = useNavigate();
  const t = useStableT();
  const can = useCan();
  const userId = useAuth('FormsSubmissions', (state) => state.user?.id);
  const [params, setParams] = useSearchParams();
  const query = React.useMemo(() => parseSearch(params), [params]);
  const search = toSearch(query);
  const setQuery = React.useCallback((next: TableQuery) => setParams(new URLSearchParams(toSearch(next)), { replace: true }), [setParams]);

  const { form, failed, assignees } = useForm(id);
  const list = useRequest<SubmissionList>(`${listApi(id)}${search}`, { keep: true });

  const [statsOpen, setStatsOpen] = React.useState(() => {
    try {
      return window.localStorage.getItem(STATS_KEY) === '1';
    } catch {
      return false;
    }
  });
  const toggleStats = () => {
    setStatsOpen((open) => {
      try {
        window.localStorage.setItem(STATS_KEY, open ? '0' : '1');
      } catch {
        // Private mode: the choice lasts for this page.
      }
      return !open;
    });
  };

  const Stats = useStatsComponent(statsOpen);

  const key = prefsKey(id, userId);
  const [prefs, setPrefs] = React.useState<ColumnPrefs | null>(() => readPrefs(window.localStorage, key));
  React.useEffect(() => setPrefs(readPrefs(window.localStorage, key)), [key]);
  const savePrefs = React.useCallback(
    (next: ColumnPrefs) => {
      const value = next.order.length || next.hidden.length || next.shown.length ? next : null;
      setPrefs(value);
      if (value) writePrefs(window.localStorage, key, value);
      else window.localStorage.removeItem(key);
    },
    [key],
  );

  const fields = list.data?.meta.fields ?? NO_FIELDS;
  const columns = React.useMemo(() => arrange(columnsOf(fields), prefs), [fields, prefs]);
  const visible = React.useMemo(() => columns.filter((column) => column.visible), [columns]);
  const headers = React.useMemo(() => visible.map((column) => ({ name: column.id, label: columnLabel(t, column) })), [visible, t]);
  const rows = list.data?.data ?? NO_ROWS;
  const base = listPath(id);
  const open = React.useCallback((href: string) => navigate(href), [navigate]);
  const onSort = React.useCallback((column: Column) => setQuery({ ...query, sort: nextSort(column, query.sort ?? 'createdAt:desc'), page: '1' }), [query, setQuery]);

  if (failed || (list.error && !list.data)) return <Page.Error />;
  if (!form) return <Page.Loading />;

  const pagination = list.data?.meta.pagination;
  const chips = activeFilters(query, fields);
  const filtered = chips.length > 0 || Boolean(query.q);
  const firstLoad = !list.data;
  const count = pagination?.total ?? 0;
  const subtitle = firstLoad ? ' ' : t('submissions.found', '{n} submission(s) found', { n: count }) + (list.data?.meta.truncated ? ` · ${t('submissions.truncated', 'answer filters and sorts scan the newest 5000 only')}` : '');
  const detailHref = (row: SubmissionItem) => `${base}/${row.id}?${search}`;

  return (
    <Page.Main>
      <Page.Title>{t('submissions.title', 'Submissions: {name}', { name: form.name })}</Page.Title>
      <Layouts.Header
        title={form.name}
        subtitle={subtitle}
        navigationAction={<BackButton fallback={`${HOME}/forms/${id}`} />}
        primaryAction={can.export ? <ExportMenu formId={id} slug={form.slug} query={query} /> : undefined}
      />
      <Layouts.Action
        startActions={
          <>
            <SearchBox value={query.q ?? ''} onChange={(q) => setQuery({ ...query, q: q || undefined, page: '1' })} />
            <FiltersTrigger query={query} fields={fields} locales={form.definition.locales} version={form.version} assignees={assignees} onChange={setQuery} />
            <FilterTags query={query} chips={chips} assignees={assignees} onChange={setQuery} />
          </>
        }
        endActions={
          <>
            <Button variant={statsOpen ? 'secondary' : 'tertiary'} size="S" startIcon={<ChartPie />} onClick={toggleStats} aria-expanded={statsOpen} aria-controls="forms-stats">
              {t('submissions.stats', 'Statistics')}
            </Button>
            <ViewSettings columns={columns} onChange={savePrefs} />
          </>
        }
      />
      <Layouts.Content>
        {statsOpen && (
          <Box id="forms-stats" background="neutral0" hasRadius shadow="tableShadow" paddingTop={6} paddingBottom={6} paddingLeft={7} paddingRight={7} marginBottom={4}>
            {Stats ? (
              <Stats formId={id} />
            ) : (
              <Flex justifyContent="center">
                <Loader small>{t('common.loading', 'Loading…')}</Loader>
              </Flex>
            )}
          </Box>
        )}
        {!firstLoad && rows.length === 0 && !filtered ? (
          <Box background="neutral0" shadow="filterShadow" hasRadius>
            <EmptyStateLayout content={t('submissions.empty', 'No submissions yet.')} hasRadius icon={<EmptyDocuments width="16rem" />} />
          </Box>
        ) : (
          <Flex gap={4} direction="column" alignItems="stretch">
            <Table.Root rows={rows} headers={headers} isLoading={firstLoad}>
              <SelectionReset rows={rows} search={search} />
              <BulkActions formId={id} can={can} />
              <Box aria-busy={list.loading} data-testid="submissions-table">
                <Table.Content>
                  <Table.Head>
                    <Table.HeaderCheckboxCell />
                    {visible.map((column, index) => (
                      <HeaderCell key={column.id} column={column} label={headers[index].label} sort={query.sort} onSort={onSort} />
                    ))}
                  </Table.Head>
                  <Table.Loading />
                  <Table.Empty content={t('submissions.noMatch', 'No submission matches these filters.')} />
                  <Table.Body>
                    {rows.map((row) => (
                      <SubmissionRow key={row.id} row={row} columns={visible} href={detailHref(row)} onOpen={open} />
                    ))}
                  </Table.Body>
                </Table.Content>
              </Box>
            </Table.Root>
            {pagination && (
              <Pagination.Root pageCount={pagination.pageCount} total={pagination.total} defaultPageSize={25} pageSize={pagination.pageSize}>
                <Pagination.PageSize options={['10', '25', '50', '100']} />
                <Pagination.Links />
              </Pagination.Root>
            )}
          </Flex>
        )}
        <VisuallyHidden aria-live="polite">{firstLoad ? '' : t('submissions.found', '{n} submission(s) found', { n: count })}</VisuallyHidden>
      </Layouts.Content>
    </Page.Main>
  );
}
