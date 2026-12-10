import { Flex, Grid, Typography } from '@strapi/design-system';

import type { ActivityStats, DailySeries, EntryStatus } from '../../../shared/types';
import { DailyBars, Dot, Ellipsis, RowLink, Stack, StatsBody, ago, n, useColors } from '../ui';

function Series({ label, total, series, unit }: { label: string; total: number; series: DailySeries; unit: string }) {
  return (
    <Flex direction="column" alignItems="stretch" gap={1}>
      <Flex justifyContent="space-between" gap={2}>
        <Typography variant="sigma" textColor="neutral600">
          {label}
        </Typography>
        <Typography variant="omega" fontWeight="bold" textColor="neutral800">
          {n(total)}
        </Typography>
      </Flex>
      <DailyBars series={series} unit={unit} height={24} />
    </Flex>
  );
}

const STATUS_LABEL: Record<EntryStatus, string> = { draft: 'Draft', published: 'Published', modified: 'Modified' };

function Body({ data }: { data: ActivityStats }) {
  const colors = useColors();
  const statusColor: Record<EntryStatus, string> = {
    published: colors.success500,
    modified: colors.warning500,
    draft: colors.neutral400,
  };
  return (
    <Stack gap={3}>
      <Grid.Root gap={4}>
        <Grid.Item col={4} s={12} direction="column" alignItems="stretch">
          <Series label="Created" total={data.totals.created} series={data.created} unit="created" />
        </Grid.Item>
        <Grid.Item col={4} s={12} direction="column" alignItems="stretch">
          <Series label="Edited" total={data.totals.updated} series={data.updated} unit="edited" />
        </Grid.Item>
        <Grid.Item col={4} s={12} direction="column" alignItems="stretch">
          <Series label="Published" total={data.totals.published} series={data.published} unit="published" />
        </Grid.Item>
      </Grid.Root>

      <Flex direction="column" alignItems="stretch" gap={0}>
        <Typography variant="sigma" textColor="neutral600">
          Last edits
        </Typography>
        {data.recent.length === 0 ? (
          <Typography variant="omega" textColor="neutral600">
            Nothing edited yet.
          </Typography>
        ) : (
          data.recent.map((entry) => (
            <RowLink key={`${entry.uid}:${entry.documentId}:${entry.locale}`} to={entry.url}>
              {entry.status ? <Dot color={statusColor[entry.status]} /> : <Dot color="transparent" />}
              <Ellipsis variant="omega" textColor="neutral800" style={{ flex: 1 }} title={entry.status ? STATUS_LABEL[entry.status] : undefined}>
                {entry.title || 'Untitled'}
                <Typography variant="pi" textColor="neutral500">
                  {'  '}
                  {entry.typeLabel}
                  {entry.locale ? ` · ${entry.locale.toUpperCase()}` : ''}
                  {entry.status ? ` · ${STATUS_LABEL[entry.status].toLowerCase()}` : ''}
                </Typography>
              </Ellipsis>
              <Typography variant="pi" textColor="neutral600" style={{ whiteSpace: 'nowrap' }}>
                {entry.editor ? `${entry.editor} · ` : ''}
                {ago(entry.updatedAt)}
              </Typography>
            </RowLink>
          ))
        )}
      </Flex>
    </Stack>
  );
}

export const ActivityWidget = () => <StatsBody widget="activity">{(data) => <Body data={data} />}</StatsBody>;
