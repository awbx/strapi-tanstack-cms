/**
 * A form's statistics (GET /forms/forms/:id/stats): submissions and starts
 * per day as bars, totals, completion rate (submissions / starts) and the
 * count per status.
 */
import * as React from 'react';

import { Box, Flex, SingleSelect, SingleSelectOption, Typography } from '@strapi/design-system';
import { useFetchClient } from '@strapi/strapi/admin';

import { API, type Stats as StatsData } from '../api';
import { bars } from '../lib/table';
import { useT } from '../utils/i18n';

const WIDTH = 640;
const HEIGHT = 120;

function Tile({ label, value }: { label: string; value: string | number }) {
  return (
    <Box padding={3} background="neutral100" hasRadius style={{ minWidth: 120 }}>
      <Typography variant="pi" textColor="neutral600" tag="p">{label}</Typography>
      <Typography variant="beta" tag="p">{value}</Typography>
    </Box>
  );
}

export function Stats({ formId, reload }: { formId: string | number; reload: number }) {
  const { t, locale } = useT();
  const { get } = useFetchClient();
  const [days, setDays] = React.useState(30);
  const [stats, setStats] = React.useState<StatsData | null>(null);
  const [failed, setFailed] = React.useState(false);

  React.useEffect(() => {
    get<{ data: StatsData }>(`${API}/forms/${formId}/stats?days=${days}`)
      .then(({ data }) => setStats(data.data))
      .catch(() => setFailed(true));
  }, [get, formId, days, reload]);

  if (failed) return <Typography textColor="danger600">{t('stats.failed', 'Statistics could not be loaded.')}</Typography>;
  if (!stats) return <Typography>{t('common.loading', 'Loading…')}</Typography>;
  const drawn = bars(stats.submissions, WIDTH, HEIGHT);
  const starts = new Map(stats.starts.map((day) => [day.day, day.count]));
  const rate = stats.totals.completionRate;
  const dayFormat = new Intl.DateTimeFormat(locale, { day: 'numeric', month: 'short' });
  const max = Math.max(1, ...stats.submissions.map((day) => day.count));

  return (
    <Flex direction="column" alignItems="stretch" gap={3} data-testid="stats">
      <Flex gap={3} wrap="wrap" alignItems="flex-end">
        <Tile label={t('stats.submissions', 'Submissions ({n} days)', { n: days })} value={stats.totals.submissions} />
        <Tile label={t('stats.starts', 'Started')} value={stats.totals.starts} />
        <Tile label={t('stats.rate', 'Completion rate')} value={rate === null ? '—' : `${Math.round(rate * 100)} %`} />
        <Tile label={t('stats.spam', 'Spam')} value={stats.totals.spam} />
        <Tile label={t('stats.allTime', 'All time')} value={stats.totals.allTime} />
        <Box>
          <SingleSelect aria-label={t('stats.period', 'Period')} value={String(days)} onChange={(value: string | number) => setDays(Number(value))} size="S">
            {[7, 30, 90, 365].map((n) => (
              <SingleSelectOption key={n} value={String(n)}>{t('stats.days', '{n} days', { n })}</SingleSelectOption>
            ))}
          </SingleSelect>
        </Box>
      </Flex>
      <Flex gap={2} wrap="wrap">
        {Object.entries(stats.totals.byStatus).map(([status, count]) => (
          <Typography key={status} variant="pi" textColor="neutral600">
            {t(`submission.${status}`, status)}: {count}
          </Typography>
        ))}
      </Flex>
      <svg viewBox={`0 0 ${WIDTH} ${HEIGHT + 20}`} width="100%" style={{ maxWidth: WIDTH }} role="img" aria-label={t('stats.chart', 'Submissions per day, highest {max}', { max })}>
        <line x1={0} x2={WIDTH} y1={HEIGHT} y2={HEIGHT} stroke="#dcdce4" />
        {drawn.map((bar) => (
          <rect key={bar.day} x={bar.x} y={bar.y} width={bar.width} height={Math.max(bar.height, bar.count ? 1 : 0)} rx={1} fill="#4945ff">
            <title>{`${dayFormat.format(new Date(bar.day))}: ${bar.count} · ${t('stats.started', '{n} started', { n: starts.get(bar.day) ?? 0 })}`}</title>
          </rect>
        ))}
        {drawn.length > 0 && (
          <>
            <text x={0} y={HEIGHT + 14} fontSize={10} fill="#666687">{dayFormat.format(new Date(drawn[0].day))}</text>
            <text x={WIDTH} y={HEIGHT + 14} fontSize={10} fill="#666687" textAnchor="end">{dayFormat.format(new Date(drawn[drawn.length - 1].day))}</text>
          </>
        )}
      </svg>
    </Flex>
  );
}
