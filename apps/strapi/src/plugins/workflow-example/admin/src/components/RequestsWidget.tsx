/** Homepage widget: requests per status, and the newest submitted ones to review. */
import * as React from 'react';

import { Box, Flex, Grid, Typography } from '@strapi/design-system';
import { Widget, useFetchClient } from '@strapi/strapi/admin';
import { Link } from 'react-router-dom';

import { KIND_LABELS, STATUS_LABELS, STATUSES, formatDateTime, type Stats } from '../api';
import { PLUGIN_ID } from '../constants';
import { StatusBadge } from './StatusBadge';

export const RequestsWidget = () => {
  const { get } = useFetchClient();
  const [stats, setStats] = React.useState<Stats | null>(null);
  const [error, setError] = React.useState(false);

  React.useEffect(() => {
    get<{ data: Stats }>(`/${PLUGIN_ID}/stats`)
      .then(({ data }) => setStats(data.data))
      .catch(() => setError(true));
  }, [get]);

  if (error) return <Widget.Error />;
  if (!stats) return <Widget.Loading />;

  return (
    <Flex direction="column" alignItems="stretch" gap={4}>
      <Grid.Root gap={2}>
        {STATUSES.map((status) => (
          <Grid.Item key={status} col={4} s={6} xs={6}>
            <Box
              tag={Link}
              to={`/plugins/${PLUGIN_ID}?status=${status}`}
              padding={3}
              hasRadius
              background="neutral100"
              width="100%"
              style={{ textDecoration: 'none' }}
            >
              <Typography variant="beta" tag="p" textColor="neutral800">
                {stats.counts[status]}
              </Typography>
              <Typography variant="pi" textColor="neutral600">
                {STATUS_LABELS[status]}
              </Typography>
            </Box>
          </Grid.Item>
        ))}
      </Grid.Root>
      <Flex direction="column" alignItems="stretch" gap={2}>
        <Typography variant="sigma" textColor="neutral600">
          Newest to review
        </Typography>
        {stats.newest.length === 0 ? (
          <Typography textColor="neutral600">Nothing waiting for review.</Typography>
        ) : (
          stats.newest.map((row) => (
            <Flex
              key={row.documentId}
              tag={Link}
              to={`/plugins/${PLUGIN_ID}/${row.documentId}`}
              justifyContent="space-between"
              gap={2}
              style={{ textDecoration: 'none' }}
            >
              <Flex direction="column" alignItems="flex-start">
                <Typography fontWeight="bold" textColor="neutral800" ellipsis>
                  {row.title || 'Untitled'}
                </Typography>
                <Typography variant="pi" textColor="neutral600">
                  {KIND_LABELS[row.kind]} · {row.submitter ?? 'former user'} · {formatDateTime(row.updatedAt)}
                </Typography>
              </Flex>
              <StatusBadge status="submitted" />
            </Flex>
          ))
        )}
      </Flex>
    </Flex>
  );
};
