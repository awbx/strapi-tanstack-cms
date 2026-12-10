import { Badge, Flex, Typography } from '@strapi/design-system';

import type { EventItem, EventsStats } from '../../../shared/types';
import { Ellipsis, RowLink, Stack, StatsBody, n } from '../ui';

const month = new Intl.DateTimeFormat(undefined, { month: 'short' });
const dayOfMonth = new Intl.DateTimeFormat(undefined, { day: 'numeric' });
const time = new Intl.DateTimeFormat(undefined, { weekday: 'short', hour: 'numeric', minute: '2-digit' });

function DateBlock({ iso, now }: { iso: string | null; now: boolean }) {
  const date = iso ? new Date(iso) : null;
  return (
    <Flex
      direction="column"
      alignItems="center"
      justifyContent="center"
      background={now ? 'primary600' : 'primary100'}
      hasRadius
      style={{ width: 40, height: 40, flex: 'none' }}
    >
      <Typography variant="pi" fontWeight="bold" textColor={now ? 'neutral0' : 'primary700'} style={{ textTransform: 'uppercase', lineHeight: 1.1 }}>
        {date ? month.format(date) : '—'}
      </Typography>
      <Typography variant="delta" tag="span" fontWeight="bold" textColor={now ? 'neutral0' : 'primary700'} style={{ lineHeight: 1.1 }}>
        {date ? dayOfMonth.format(date) : ''}
      </Typography>
    </Flex>
  );
}

function Event({ event }: { event: EventItem }) {
  const started = event.startDate ? Date.parse(event.startDate) <= Date.now() : false;
  return (
    <RowLink to={event.url}>
      <DateBlock iso={event.startDate} now={started} />
      <Flex direction="column" alignItems="stretch" flex={1} minWidth={0}>
        <Ellipsis variant="omega" fontWeight="semiBold" textColor="neutral800" style={event.cancelled ? { textDecoration: 'line-through' } : undefined}>
          {event.title}
        </Ellipsis>
        <Ellipsis variant="pi" textColor="neutral600">
          {[started ? 'Happening now' : event.startDate ? time.format(new Date(event.startDate)) : null, event.location].filter(Boolean).join(' · ')}
        </Ellipsis>
      </Flex>
      {event.cancelled ? (
        <Badge size="S" variant="danger">cancelled</Badge>
      ) : !event.published ? (
        <Badge size="S" variant="warning">draft</Badge>
      ) : null}
    </RowLink>
  );
}

function Body({ data }: { data: EventsStats }) {
  return (
    <Stack gap={3}>
      <Flex gap={4}>
        <Typography variant="pi" textColor="neutral600">
          <Typography variant="omega" fontWeight="bold" textColor="neutral800">{n(data.upcoming)}</Typography> upcoming
        </Typography>
        {data.ongoing > 0 && (
          <Typography variant="pi" textColor="neutral600">
            <Typography variant="omega" fontWeight="bold" textColor="neutral800">{n(data.ongoing)}</Typography> now
          </Typography>
        )}
        <Typography variant="pi" textColor="neutral600">
          <Typography variant="omega" fontWeight="bold" textColor="neutral800">{n(data.past)}</Typography> past
        </Typography>
        {data.unscheduled > 0 && (
          <Typography variant="pi" textColor="neutral600">
            <Typography variant="omega" fontWeight="bold" textColor="neutral800">{n(data.unscheduled)}</Typography> undated
          </Typography>
        )}
      </Flex>
      {data.next.length === 0 ? (
        <Typography variant="omega" textColor="neutral600">
          Nothing scheduled.
        </Typography>
      ) : (
        <Flex direction="column" alignItems="stretch" gap={1}>
          {data.next.map((event) => (
            <Event key={event.documentId} event={event} />
          ))}
        </Flex>
      )}
    </Stack>
  );
}

export const EventsWidget = () => <StatsBody widget="events">{(data) => <Body data={data} />}</StatsBody>;
