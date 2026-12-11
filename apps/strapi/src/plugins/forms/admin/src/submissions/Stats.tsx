/**
 * A form's statistics (GET /forms/forms/:id/stats), compact: totals and the
 * completion rate (submissions / starts), the count per status, and the
 * submissions per day as a small bar chart drawn like the dashboard's
 * widgets (an SVG in the admin theme's colours, a tooltip per day).
 * Loaded only when the panel is opened.
 */
import * as React from 'react';

import { Box, Flex, Grid, Loader, SingleSelect, SingleSelectOption, Typography } from '@strapi/design-system';
import { useTheme } from 'styled-components';

import { API, type Stats as StatsData } from '../api';
import { bars } from '../lib/table';
import { useT } from '../utils/i18n';
import { StatusBadge } from './shared';
import { useRequest } from './useRequest';

const HEIGHT = 64;

function Tile({ label, value }: { label: string; value: string | number }) {
  return (
    <Flex direction="column" alignItems="stretch" gap={1} padding={3} background="neutral100" hasRadius height="100%">
      <Typography variant="sigma" textColor="neutral600">
        {label}
      </Typography>
      <Typography variant="beta" tag="p" textColor="neutral800">
        {value}
      </Typography>
    </Flex>
  );
}

function useWidth<T extends HTMLElement>(): [React.RefObject<T>, number] {
  const ref = React.useRef<T>(null);
  const [width, setWidth] = React.useState(0);
  React.useLayoutEffect(() => {
    const element = ref.current;
    if (!element) return undefined;
    setWidth(element.clientWidth);
    const observer = new ResizeObserver(([entry]) => setWidth(Math.floor(entry.contentRect.width)));
    observer.observe(element);
    return () => observer.disconnect();
  }, []);
  return [ref, width];
}

function Chart({ stats }: { stats: StatsData }) {
  const { t, locale } = useT();
  const colors = (useTheme() as unknown as { colors: Record<string, string> }).colors;
  const [ref, width] = useWidth<HTMLDivElement>();
  const [active, setActive] = React.useState<number | null>(null);
  const drawn = React.useMemo(() => (width ? bars(stats.submissions, width, HEIGHT - 2) : []), [stats.submissions, width]);
  const starts = React.useMemo(() => new Map(stats.starts.map((day) => [day.day, day.count])), [stats.starts]);
  const dayFormat = React.useMemo(() => new Intl.DateTimeFormat(locale, { day: 'numeric', month: 'short', timeZone: 'UTC' }), [locale]);
  const max = Math.max(1, ...stats.submissions.map((day) => day.count));
  const bar = active === null ? null : drawn[active];
  return (
    <Box ref={ref} position="relative" width="100%" onMouseLeave={() => setActive(null)}>
      {width > 0 && (
        <svg width={width} height={HEIGHT} role="img" aria-label={t('stats.chart', 'Submissions per day, highest {max}', { max })} style={{ display: 'block', overflow: 'visible' }}>
          <line x1={0} x2={width} y1={HEIGHT - 0.5} y2={HEIGHT - 0.5} stroke={colors.neutral200} />
          {drawn.map((item, index) => (
            <g key={item.day}>
              {item.count > 0 && <rect x={item.x} y={item.y} width={item.width} height={Math.max(2, item.height)} rx={Math.min(2, item.width / 2)} fill={active === index ? colors.primary700 : colors.primary600} opacity={active === null || active === index ? 1 : 0.55} />}
              <rect x={item.x - 1} y={0} width={item.width + 2} height={HEIGHT} fill="transparent" onMouseEnter={() => setActive(index)} />
            </g>
          ))}
        </svg>
      )}
      {bar && (
        <Box
          position="absolute"
          background="neutral900"
          hasRadius
          paddingLeft={2}
          paddingRight={2}
          paddingTop={1}
          paddingBottom={1}
          style={{ bottom: HEIGHT + 6, left: Math.min(Math.max(0, bar.x + bar.width / 2 - 80), width - 160), width: 160, pointerEvents: 'none', textAlign: 'center', zIndex: 2 }}
        >
          <Typography variant="pi" textColor="neutral0">
            {dayFormat.format(new Date(bar.day))}: <strong>{bar.count}</strong> · {t('stats.started', '{n} started', { n: starts.get(bar.day) ?? 0 })}
          </Typography>
        </Box>
      )}
      {drawn.length > 0 && (
        <Flex justifyContent="space-between" paddingTop={1}>
          <Typography variant="pi" textColor="neutral500">
            {dayFormat.format(new Date(drawn[0].day))}
          </Typography>
          <Typography variant="pi" textColor="neutral500">
            {dayFormat.format(new Date(drawn[drawn.length - 1].day))}
          </Typography>
        </Flex>
      )}
    </Box>
  );
}

export default function Stats({ formId }: { formId: string }) {
  const { t } = useT();
  const [days, setDays] = React.useState(30);
  const { data, error } = useRequest<{ data: StatsData }>(`${API}/forms/${formId}/stats?days=${days}`, { keep: true, fresh: 60_000 });
  const stats = data?.data;
  if (error && !stats) return <Typography textColor="danger600">{t('stats.failed', 'Statistics could not be loaded.')}</Typography>;
  if (!stats)
    return (
      <Flex justifyContent="center" padding={6}>
        <Loader small>{t('common.loading', 'Loading…')}</Loader>
      </Flex>
    );
  const rate = stats.totals.completionRate;
  return (
    <Flex direction="column" alignItems="stretch" gap={4} data-testid="stats">
      <Flex justifyContent="space-between" alignItems="center" gap={2}>
        <Typography variant="delta" tag="h2">
          {t('submissions.stats', 'Statistics')}
        </Typography>
        <SingleSelect aria-label={t('stats.period', 'Period')} value={String(days)} onChange={(value: string | number) => setDays(Number(value))} size="S">
          {[7, 30, 90, 365].map((n) => (
            <SingleSelectOption key={n} value={String(n)}>
              {t('stats.days', '{n} days', { n })}
            </SingleSelectOption>
          ))}
        </SingleSelect>
      </Flex>
      <Grid.Root gap={3}>
        <Grid.Item col={3} s={6} xs={12} direction="column" alignItems="stretch">
          <Tile label={t('stats.submissions', 'Submissions ({n} days)', { n: days })} value={stats.totals.submissions} />
        </Grid.Item>
        <Grid.Item col={3} s={6} xs={12} direction="column" alignItems="stretch">
          <Tile label={t('stats.starts', 'Started')} value={stats.totals.starts} />
        </Grid.Item>
        <Grid.Item col={3} s={6} xs={12} direction="column" alignItems="stretch">
          <Tile label={t('stats.rate', 'Completion rate')} value={rate === null ? '-' : `${Math.round(rate * 100)} %`} />
        </Grid.Item>
        <Grid.Item col={3} s={6} xs={12} direction="column" alignItems="stretch">
          <Tile label={t('stats.allTime', 'All time')} value={stats.totals.allTime} />
        </Grid.Item>
      </Grid.Root>
      <Chart stats={stats} />
      <Flex gap={3} wrap="wrap">
        {Object.entries(stats.totals.byStatus).map(([status, count]) => (
          <Flex key={status} gap={1}>
            <StatusBadge status={status} />
            <Typography variant="omega" textColor="neutral800">
              {count}
            </Typography>
          </Flex>
        ))}
      </Flex>
    </Flex>
  );
}
