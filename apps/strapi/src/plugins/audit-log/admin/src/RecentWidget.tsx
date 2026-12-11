/**
 * Homepage widget "Recent activity" (in "Add widget"): the last actions
 * recorded in the audit log, for those who may read it.
 */
import * as React from 'react';
import { Badge, Box, Flex, Typography } from '@strapi/design-system';
import { Widget, useFetchClient } from '@strapi/strapi/admin';
import { Link } from 'react-router-dom';

import { PLUGIN_ID, type AuditItem, type AuditList } from '../../shared/types';
import { ACTION_LABELS, ACTION_VARIANTS, formatTime, relative } from './api';

function Row({ item }: { item: AuditItem }) {
  const content = (
    <Flex gap={2} alignItems="center">
      <Badge size="S" variant={ACTION_VARIANTS[item.action] ?? 'neutral'}>
        {ACTION_LABELS[item.action] ?? item.action}
      </Badge>
      <Flex direction="column" alignItems="stretch" flex={1} minWidth={0}>
        <Typography variant="omega" fontWeight="semiBold" textColor="neutral800" ellipsis>
          {item.label ?? item.entryId ?? item.typeLabel ?? '—'}
        </Typography>
        <Typography variant="pi" textColor="neutral600" ellipsis title={formatTime(item.at)}>
          {[item.typeLabel, item.locale, item.actor, relative(item.at)].filter(Boolean).join(' · ')}
        </Typography>
      </Flex>
    </Flex>
  );
  return item.url ? (
    <Box tag={Link} to={item.url} padding={2} hasRadius background="neutral0" style={{ textDecoration: 'none', display: 'block' }}>
      {content}
    </Box>
  ) : (
    <Box padding={2}>{content}</Box>
  );
}

export function RecentWidget() {
  const { get } = useFetchClient();
  const [state, setState] = React.useState<{ status: 'loading' | 'error' | 'forbidden' } | { status: 'ok'; items: AuditItem[] }>({ status: 'loading' });

  React.useEffect(() => {
    let alive = true;
    get<AuditList>(`/${PLUGIN_ID}/logs?pageSize=6`)
      .then((res) => alive && setState({ status: 'ok', items: res.data.data }))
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
  if (state.items.length === 0) return <Widget.NoData>Nothing recorded yet.</Widget.NoData>;
  return (
    <Flex direction="column" alignItems="stretch" gap={1}>
      {state.items.map((item) => (
        <Row key={item.id} item={item} />
      ))}
    </Flex>
  );
}
