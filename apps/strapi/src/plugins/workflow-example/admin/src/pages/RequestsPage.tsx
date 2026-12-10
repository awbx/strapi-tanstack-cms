/** Every request, newest first, filtered by status; a row opens the detail view. */
import * as React from 'react';

import {
  Box,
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
import { Layouts, Page, Pagination, useFetchClient, useQueryParams } from '@strapi/strapi/admin';
import { useNavigate } from 'react-router-dom';

import { KIND_LABELS, STATUS_LABELS, STATUSES, formatDate, formatDateTime, type RequestList } from '../api';
import { StatusBadge } from '../components/StatusBadge';
import { PLUGIN_ID } from '../constants';

type Query = { status?: string; page?: string; pageSize?: string };

export const RequestsPage = () => {
  const { get } = useFetchClient();
  const navigate = useNavigate();
  const [{ query }, setQuery] = useQueryParams<Query>();
  const [list, setList] = React.useState<RequestList | null>(null);
  const [error, setError] = React.useState(false);

  const status = query.status && (STATUSES as string[]).includes(query.status) ? query.status : '';
  const page = query.page ?? '1';
  const pageSize = query.pageSize ?? '20';

  React.useEffect(() => {
    let cancelled = false;
    const params = new URLSearchParams({ page, pageSize, ...(status ? { status } : {}) });
    get<RequestList>(`/${PLUGIN_ID}/requests?${params}`)
      .then(({ data }) => !cancelled && setList(data))
      .catch(() => !cancelled && setError(true));
    return () => {
      cancelled = true;
    };
  }, [get, status, page, pageSize]);

  if (error) return <Page.Error />;
  if (!list) return <Page.Loading />;

  const { total } = list.meta.pagination;
  return (
    <Page.Main>
      <Page.Title>Requests</Page.Title>
      <Layouts.Header
        title="Requests"
        subtitle={`${total} ${total === 1 ? 'request' : 'requests'}${status ? ` ${STATUS_LABELS[status as keyof typeof STATUS_LABELS].toLowerCase()}` : ''}`}
      />
      <Layouts.Action
        startActions={
          <Box width="240px">
            <SingleSelect
              aria-label="Filter by status"
              placeholder="All statuses"
              value={status}
              onClear={() => setQuery({ status: undefined, page: '1' } as Query)}
              onChange={(value) => setQuery({ status: String(value), page: '1' })}
            >
              {STATUSES.map((s) => (
                <SingleSelectOption key={s} value={s}>
                  {STATUS_LABELS[s]}
                </SingleSelectOption>
              ))}
            </SingleSelect>
          </Box>
        }
      />
      <Layouts.Content>
        {list.data.length === 0 ? (
          <EmptyStateLayout content={status ? 'No request has this status.' : 'No request yet. They appear here once users file them on the site.'} />
        ) : (
          <Flex direction="column" alignItems="stretch" gap={4}>
            <Table colCount={6} rowCount={list.data.length + 1}>
              <Thead>
                <Tr>
                  <Th><Typography variant="sigma">Title</Typography></Th>
                  <Th><Typography variant="sigma">Kind</Typography></Th>
                  <Th><Typography variant="sigma">Requested by</Typography></Th>
                  <Th><Typography variant="sigma">Needed on</Typography></Th>
                  <Th><Typography variant="sigma">Status</Typography></Th>
                  <Th><Typography variant="sigma">Updated</Typography></Th>
                </Tr>
              </Thead>
              <Tbody>
                {list.data.map((row) => (
                  <Tr key={row.documentId} onClick={() => navigate(row.documentId)} style={{ cursor: 'pointer' }}>
                    <Td>
                      <Typography fontWeight="bold" ellipsis>{row.title || 'Untitled'}</Typography>
                    </Td>
                    <Td>
                      <Typography>{KIND_LABELS[row.kind]}</Typography>
                    </Td>
                    <Td>
                      <Typography>{row.submitter ?? '—'}</Typography>
                    </Td>
                    <Td>
                      <Typography>{formatDate(row.neededOn)}</Typography>
                    </Td>
                    <Td>
                      <StatusBadge status={row.status} />
                    </Td>
                    <Td>
                      <Typography textColor="neutral600">{formatDateTime(row.updatedAt)}</Typography>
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
