/**
 * Homepage widget "Scheduled": what publishes or unpublishes in the next 7
 * days, and schedules that failed in the last 7 days, each linking to its
 * entry. Only the content types the admin can read.
 */
import * as React from 'react';
import { Badge, Box, Flex, Typography } from '@strapi/design-system';
import { Widget, useFetchClient } from '@strapi/strapi/admin';
import { Link } from 'react-router-dom';

import type { UpcomingSchedules } from '../../shared/types';
import { BASE, formatTime, relative, timeZoneLabel } from './api';

type Item = UpcomingSchedules['upcoming'][number];

function Row({ item, failed }: { item: Item; failed?: boolean }) {
  return (
    <Box tag={Link} to={item.url} padding={2} hasRadius background="neutral0" style={{ textDecoration: 'none', display: 'block' }}>
      <Flex gap={2} alignItems="center">
        <Badge size="S" variant={failed ? 'danger' : item.action === 'publish' ? 'success' : 'warning'}>
          {failed ? 'failed' : item.action}
        </Badge>
        <Flex direction="column" alignItems="stretch" flex={1} minWidth={0}>
          <Typography variant="omega" fontWeight="semiBold" textColor="neutral800" ellipsis>
            {item.title ?? item.documentId}
          </Typography>
          <Typography variant="pi" textColor={failed ? 'danger600' : 'neutral600'} ellipsis>
            {[item.typeLabel, item.locale, failed ? item.error?.split('\n')[0] : `${formatTime(item.at)} (${relative(item.at)})`].filter(Boolean).join(' · ')}
          </Typography>
        </Flex>
      </Flex>
    </Box>
  );
}

export function UpcomingWidget() {
  const { get } = useFetchClient();
  const [state, setState] = React.useState<{ status: 'loading' | 'error' | 'forbidden' } | { status: 'ok'; data: UpcomingSchedules }>({ status: 'loading' });

  React.useEffect(() => {
    let alive = true;
    get<{ data: UpcomingSchedules }>(`${BASE}/upcoming?days=7`)
      .then((res) => alive && setState({ status: 'ok', data: res.data.data }))
      .catch((error: { status?: number; response?: { status?: number } }) => {
        if (alive) setState({ status: (error?.status ?? error?.response?.status) === 403 ? 'forbidden' : 'error' });
      });
    return () => {
      alive = false;
    };
  }, [get]);

  if (state.status === 'loading') return <Widget.Loading />;
  if (state.status === 'forbidden') return <Widget.NoPermissions />;
  if (state.status === 'error') return <Widget.Error />;
  const { upcoming, failed } = state.data;
  return (
    <Flex direction="column" alignItems="stretch" gap={2}>
      {failed.length > 0 && (
        <Flex direction="column" alignItems="stretch" gap={1}>
          {failed.map((item: Item) => (
            <Row key={item.id} item={item} failed />
          ))}
        </Flex>
      )}
      {upcoming.length === 0 ? (
        <Typography variant="omega" textColor="neutral600">
          Nothing scheduled in the next 7 days.
        </Typography>
      ) : (
        <Flex direction="column" alignItems="stretch" gap={1}>
          {upcoming.map((item: Item) => (
            <Row key={item.id} item={item} />
          ))}
        </Flex>
      )}
      <Typography variant="pi" textColor="neutral500">
        Times in {timeZoneLabel()}
      </Typography>
    </Flex>
  );
}
