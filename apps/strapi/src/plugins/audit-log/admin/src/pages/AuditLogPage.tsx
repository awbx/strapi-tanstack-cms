/**
 * "Audit log": every recorded action, newest first, with filters (actor,
 * action, content type, date range), pagination and a CSV export of what the
 * filters select. The filters live in the URL, so a filtered view can be shared.
 */
import * as React from 'react';

import {
  Badge,
  Box,
  Button,
  DatePicker,
  EmptyStateLayout,
  Flex,
  SingleSelect,
  SingleSelectOption,
  Table,
  Tbody,
  Td,
  Th,
  Thead,
  Tr,
  Typography,
} from '@strapi/design-system';
import { Download } from '@strapi/icons';
import { Layouts, Page, Pagination, useFetchClient, useNotification, useQueryParams } from '@strapi/strapi/admin';
import { Link } from 'react-router-dom';

import { PLUGIN_ID, type AuditFilters, type AuditItem, type AuditList, type AuditQuery } from '../../../shared/types';
import { ACTION_LABELS, ACTION_VARIANTS, formatDay, formatTime, parseDay, relative, serverQuery } from '../api';

type Query = AuditQuery;

function Entry({ item }: { item: AuditItem }) {
  const text = item.label ?? item.entryId ?? '—';
  return (
    <Flex direction="column" alignItems="flex-start" gap={1} minWidth={0}>
      {item.url ? (
        <Typography tag={Link} to={item.url} textColor="primary600" fontWeight="semiBold" ellipsis>
          {text}
        </Typography>
      ) : (
        <Typography fontWeight="semiBold" ellipsis>
          {text}
        </Typography>
      )}
      {item.changedFields && item.changedFields.length > 0 && (
        <Typography variant="pi" textColor="neutral600" ellipsis title={item.changedFields.join(', ')}>
          Changed: {item.changedFields.join(', ')}
        </Typography>
      )}
    </Flex>
  );
}

export const AuditLogPage = () => {
  const { get } = useFetchClient();
  const { toggleNotification } = useNotification();
  const [{ query }, setQuery] = useQueryParams<Query>();
  const [list, setList] = React.useState<AuditList | null>(null);
  const [filters, setFilters] = React.useState<AuditFilters | null>(null);
  const [error, setError] = React.useState(false);
  const [exporting, setExporting] = React.useState(false);

  const params = serverQuery(query).toString();

  React.useEffect(() => {
    let cancelled = false;
    get<{ data: AuditFilters }>(`/${PLUGIN_ID}/filters`)
      .then(({ data }) => !cancelled && setFilters(data.data))
      .catch(() => !cancelled && setFilters({ actors: [], actions: [], contentTypes: [] }));
    return () => {
      cancelled = true;
    };
  }, [get]);

  React.useEffect(() => {
    let cancelled = false;
    get<AuditList>(`/${PLUGIN_ID}/logs?${params}`)
      .then(({ data }) => !cancelled && setList(data))
      .catch(() => !cancelled && setError(true));
    return () => {
      cancelled = true;
    };
  }, [get, params]);

  /** Sets one filter and goes back to page 1. */
  const filter = (key: keyof Query, value: string | undefined) => setQuery({ [key]: value || undefined, page: '1' } as Query);

  async function exportCsv() {
    setExporting(true);
    try {
      const { data } = await get<string>(`/${PLUGIN_ID}/logs/export.csv?${serverQuery(query, false)}`, { responseType: 'text' });
      const url = URL.createObjectURL(new Blob([data], { type: 'text/csv;charset=utf-8' }));
      const link = document.createElement('a');
      link.href = url;
      link.download = `audit-log-${formatDay(new Date())}.csv`;
      link.click();
      URL.revokeObjectURL(url);
    } catch {
      toggleNotification({ type: 'danger', message: 'The export failed. Try again.' });
    } finally {
      setExporting(false);
    }
  }

  if (error) return <Page.Error />;
  if (!list) return <Page.Loading />;

  const { total } = list.meta.pagination;
  const filtered = Boolean(query.actor || query.action || query.contentType || query.from || query.to);
  return (
    <Page.Main>
      <Page.Title>Audit log</Page.Title>
      <Layouts.Header
        title="Audit log"
        subtitle={`${total} ${total === 1 ? 'entry' : 'entries'}${filtered ? ' match the filters' : ''}. Times in your time zone.`}
        primaryAction={
          <Button variant="secondary" startIcon={<Download />} loading={exporting} disabled={total === 0} onClick={() => void exportCsv()}>
            Export CSV
          </Button>
        }
      />
      <Layouts.Action
        startActions={
          <Flex gap={2} wrap="wrap">
            <Box width="220px">
              <SingleSelect aria-label="Actor" placeholder="All actors" value={query.actor ?? ''} onClear={() => filter('actor', undefined)} onChange={(v) => filter('actor', String(v))}>
                {(filters?.actors ?? []).map((a) => (
                  <SingleSelectOption key={a.value} value={a.value}>
                    {a.label}
                  </SingleSelectOption>
                ))}
              </SingleSelect>
            </Box>
            <Box width="180px">
              <SingleSelect aria-label="Action" placeholder="All actions" value={query.action ?? ''} onClear={() => filter('action', undefined)} onChange={(v) => filter('action', String(v))}>
                {(filters?.actions ?? []).map((a) => (
                  <SingleSelectOption key={a} value={a}>
                    {ACTION_LABELS[a] ?? a}
                  </SingleSelectOption>
                ))}
              </SingleSelect>
            </Box>
            <Box width="200px">
              <SingleSelect
                aria-label="Content type"
                placeholder="All content types"
                value={query.contentType ?? ''}
                onClear={() => filter('contentType', undefined)}
                onChange={(v) => filter('contentType', String(v))}
              >
                {(filters?.contentTypes ?? []).map((t) => (
                  <SingleSelectOption key={t.value} value={t.value}>
                    {t.label}
                  </SingleSelectOption>
                ))}
              </SingleSelect>
            </Box>
            <Box width="160px">
              <DatePicker
                aria-label="From"
                placeholder="From"
                value={parseDay(query.from)}
                maxDate={parseDay(query.to)}
                onChange={(date) => filter('from', date ? formatDay(date) : undefined)}
                onClear={() => filter('from', undefined)}
                clearLabel="Clear the start date"
              />
            </Box>
            <Box width="160px">
              <DatePicker
                aria-label="To"
                placeholder="To"
                value={parseDay(query.to)}
                minDate={parseDay(query.from)}
                onChange={(date) => filter('to', date ? formatDay(date) : undefined)}
                onClear={() => filter('to', undefined)}
                clearLabel="Clear the end date"
              />
            </Box>
          </Flex>
        }
      />
      <Layouts.Content>
        {list.data.length === 0 ? (
          <EmptyStateLayout content={filtered ? 'Nothing matches these filters.' : 'Nothing recorded yet. Changes made in the admin appear here.'} />
        ) : (
          <Flex direction="column" alignItems="stretch" gap={4}>
            <Table colCount={6} rowCount={list.data.length + 1}>
              <Thead>
                <Tr>
                  <Th><Typography variant="sigma">Time</Typography></Th>
                  <Th><Typography variant="sigma">Actor</Typography></Th>
                  <Th><Typography variant="sigma">Action</Typography></Th>
                  <Th><Typography variant="sigma">Content type</Typography></Th>
                  <Th><Typography variant="sigma">Entry</Typography></Th>
                  <Th><Typography variant="sigma">Locale</Typography></Th>
                </Tr>
              </Thead>
              <Tbody>
                {list.data.map((item) => (
                  <Tr key={item.id}>
                    <Td>
                      <Typography textColor="neutral800" title={relative(item.at)}>
                        {formatTime(item.at)}
                      </Typography>
                    </Td>
                    <Td style={{ maxWidth: 260 }}>
                      <Typography ellipsis title={item.ip ? `${item.actor}, from ${item.ip}` : item.actor}>
                        {item.actor}
                      </Typography>
                    </Td>
                    <Td>
                      <Badge variant={ACTION_VARIANTS[item.action] ?? 'neutral'}>{ACTION_LABELS[item.action] ?? item.action}</Badge>
                    </Td>
                    <Td>
                      <Typography>{item.typeLabel ?? '—'}</Typography>
                    </Td>
                    <Td style={{ maxWidth: 360 }}>
                      <Entry item={item} />
                    </Td>
                    <Td>
                      <Typography>{item.locale === '*' ? 'all' : (item.locale ?? '—')}</Typography>
                    </Td>
                  </Tr>
                ))}
              </Tbody>
            </Table>
            <Pagination.Root {...list.meta.pagination}>
              <Pagination.PageSize />
              <Pagination.Links />
            </Pagination.Root>
          </Flex>
        )}
      </Layouts.Content>
    </Page.Main>
  );
};
