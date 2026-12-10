import { Badge, Flex, Grid, Typography } from '@strapi/design-system';

import type { InboxStats, MessageStatus } from '../../../shared/types';
import { DailyBars, Ellipsis, Kpi, RowLink, Stack, StatsBody, TextLink, ago, n } from '../ui';

const STATUS_BADGE: Record<MessageStatus, 'primary' | 'neutral' | 'success' | 'danger'> = {
  new: 'primary',
  read: 'neutral',
  answered: 'success',
  spam: 'danger',
};

function Body({ data }: { data: InboxStats }) {
  const { byStatus, leads } = data;
  return (
    <Stack gap={3}>
      <Grid.Root gap={3}>
        <Grid.Item col={4} xs={12} direction="column" alignItems="stretch">
          <Kpi
            label="New"
            value={n(byStatus.new)}
            tone={byStatus.new ? 'danger' : undefined}
            hint={`${n(data.newThisWeek)} this week`}
          />
        </Grid.Item>
        <Grid.Item col={8} xs={12} direction="column" alignItems="stretch">
          <DailyBars series={data.series} unit="messages" height={30} />
        </Grid.Item>
        <Grid.Item col={12} direction="column" alignItems="stretch">
          <Flex justifyContent="space-between" gap={2} wrap="wrap">
            <Typography variant="pi" textColor="neutral600">
              {n(byStatus.read)} read · {n(byStatus.answered)} answered · {n(byStatus.spam)} spam
            </Typography>
            {leads ? (
              <TextLink to={leads.listUrl}>
                {n(leads.total)} lead{leads.total === 1 ? '' : 's'}
                {leads.newThisWeek ? ` (+${n(leads.newThisWeek)} this week)` : ''}
              </TextLink>
            ) : null}
          </Flex>
        </Grid.Item>
      </Grid.Root>

      <Flex direction="column" alignItems="stretch" gap={0}>
        {data.latest.length === 0 ? (
          <Typography variant="omega" textColor="neutral600">
            No messages yet.
          </Typography>
        ) : (
          data.latest.map((message) => (
            <RowLink key={message.documentId} to={message.url}>
              <Ellipsis variant="omega" fontWeight={message.status === 'new' ? 'bold' : 'regular'} textColor="neutral800" style={{ flex: 1 }}>
                {message.subject || '(no subject)'}
              </Ellipsis>
              <Typography variant="pi" textColor="neutral600" style={{ whiteSpace: 'nowrap' }}>
                {message.name} · {ago(message.createdAt)}
              </Typography>
              <Badge size="S" variant={STATUS_BADGE[message.status]} minWidth="7.6rem" justifyContent="center">
                {message.status}
              </Badge>
            </RowLink>
          ))
        )}
      </Flex>
    </Stack>
  );
}

export const InboxWidget = () => <StatsBody widget="inbox">{(data) => <Body data={data} />}</StatsBody>;
