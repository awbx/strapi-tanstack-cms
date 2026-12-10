import { Flex, Grid, Typography } from '@strapi/design-system';

import type { ProviderCount, UsersStats } from '../../../shared/types';
import { DailyBars, Kpi, Meter, Stack, StatsBody, n, percent, useColors } from '../ui';

const PROVIDER_LABEL: Record<string, string> = {
  local: 'Password',
  magic_link: 'Magic link',
  phone: 'Phone',
};
const providerLabel = (p: string) => PROVIDER_LABEL[p] ?? p.replace(/^\w/, (c) => c.toUpperCase());

function Ratio({ label, part, total, color }: { label: string; part: number; total: number; color?: string }) {
  return (
    <Flex direction="column" alignItems="stretch" gap={1}>
      <Flex justifyContent="space-between" gap={2}>
        <Typography variant="pi" textColor="neutral600">
          {label}
        </Typography>
        <Typography variant="pi" textColor="neutral600">
          <Typography variant="pi" fontWeight="bold" textColor="neutral800">
            {n(part)}
          </Typography>{' '}
          ({percent(part, total)}%)
        </Typography>
      </Flex>
      <Meter value={total ? part / total : 0} label={`${label}: ${percent(part, total)}%`} color={color} />
    </Flex>
  );
}

function Providers({ title, rows }: { title: string; rows: ProviderCount[] }) {
  return (
    <Typography variant="pi" textColor="neutral600">
      {title}:{' '}
      {rows.length
        ? rows.map((r, i) => (
            <span key={r.provider}>
              {i ? ' · ' : ''}
              {providerLabel(r.provider)}{' '}
              <Typography variant="pi" fontWeight="bold" textColor="neutral800">
                {n(r.users)}
              </Typography>
            </span>
          ))
        : 'none yet'}
    </Typography>
  );
}

function Body({ data }: { data: UsersStats }) {
  const colors = useColors();
  return (
    <Stack gap={3}>
      <Grid.Root gap={5}>
        <Grid.Item col={5} s={12} direction="column" alignItems="stretch" gap={3}>
          <Flex gap={6} alignItems="flex-start">
            <Kpi label="Users" value={n(data.total)} />
            <Kpi label="New" value={`+${n(data.newThisWeek)}`} hint={`${n(data.newThisMonth)} in 30 days`} />
          </Flex>
          <DailyBars series={data.series} unit="sign-ups" height={40} />
        </Grid.Item>
        <Grid.Item col={7} s={12} direction="column" alignItems="stretch" gap={3}>
          <Ratio label="Email confirmed" part={data.confirmed} total={data.total} color={colors.success500} />
          <Ratio label="Profile completed" part={data.profileCompleted} total={data.total} />
          <Ratio label="Newsletter opt-in" part={data.newsletter} total={data.total} color={colors.secondary500} />
          {data.subscribers && (
            <Typography variant="pi" textColor="neutral600">
              <Typography variant="pi" fontWeight="bold" textColor="neutral800">
                {n(data.subscribers.subscribed)}
              </Typography>{' '}
              newsletter subscribers · {n(data.subscribers.pending)} awaiting confirmation
            </Typography>
          )}
          <Typography variant="pi" textColor={data.blocked ? 'danger700' : 'neutral600'}>
            <Typography variant="pi" fontWeight="bold" textColor="inherit">
              {n(data.blocked)}
            </Typography>{' '}
            blocked · {n(data.unconfirmed)} unconfirmed
          </Typography>
        </Grid.Item>
      </Grid.Root>
      <Flex direction="column" alignItems="stretch" gap={1}>
        <Providers title="Signed up with" rows={data.providers} />
        {data.identities && <Providers title="Sign-in methods linked" rows={data.identities} />}
      </Flex>
    </Stack>
  );
}

export const UsersWidget = () => <StatsBody widget="users">{(data) => <Body data={data} />}</StatsBody>;
