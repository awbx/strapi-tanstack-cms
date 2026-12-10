import { Box, Flex, Grid, Typography } from '@strapi/design-system';
import { CheckCircle, WarningCircle } from '@strapi/icons';

import type { MediaKind, MediaStats } from '../../../shared/types';
import { Ellipsis, Kpi, Meter, Stack, StatsBody, TextLink, bytes, n, useColors } from '../ui';

const KINDS: Array<{ kind: MediaKind; label: string }> = [
  { kind: 'image', label: 'Images' },
  { kind: 'video', label: 'Videos' },
  { kind: 'audio', label: 'Audio' },
  { kind: 'document', label: 'Documents' },
];

function Body({ data }: { data: MediaStats }) {
  const colors = useColors();
  const largest = Math.max(1, ...KINDS.map(({ kind }) => data.byKind[kind].bytes));
  return (
    <Stack gap={3}>
      <Grid.Root gap={5}>
        <Grid.Item col={5} s={12} direction="column" alignItems="stretch" gap={3}>
          <Flex gap={6} alignItems="flex-start">
            <Kpi label="Files" value={n(data.files)} />
            <Kpi label="Size" value={bytes(data.totalBytes)} />
          </Flex>
          <Flex gap={2} alignItems="flex-start">
            <Box paddingTop="2px" style={{ flex: 'none' }}>
              {data.imagesMissingAlt ? (
                <WarningCircle fill="warning600" width="1.4rem" height="1.4rem" aria-hidden />
              ) : (
                <CheckCircle fill="success600" width="1.4rem" height="1.4rem" aria-hidden />
              )}
            </Box>
            <Flex direction="column" alignItems="flex-start">
              <Typography variant="omega" fontWeight="semiBold" textColor="neutral800">
                {data.imagesMissingAlt
                  ? `${n(data.imagesMissingAlt)} of ${n(data.images)} images lack alt text`
                  : 'Every image has alt text'}
              </Typography>
              {data.imagesMissingAlt > 0 && <TextLink to={data.libraryUrl}>Describe them in the library</TextLink>}
            </Flex>
          </Flex>
        </Grid.Item>
        <Grid.Item col={7} s={12} direction="column" alignItems="stretch" gap={2}>
          {KINDS.map(({ kind, label }) => (
            <Flex key={kind} direction="column" alignItems="stretch" gap={1}>
              <Flex justifyContent="space-between" gap={2}>
                <Typography variant="pi" textColor="neutral600">
                  {label}{' '}
                  <Typography variant="pi" fontWeight="bold" textColor="neutral800">
                    {n(data.byKind[kind].count)}
                  </Typography>
                </Typography>
                <Typography variant="pi" textColor="neutral600">
                  {bytes(data.byKind[kind].bytes)}
                </Typography>
              </Flex>
              <Meter value={data.byKind[kind].bytes / largest} label={`${label}: ${bytes(data.byKind[kind].bytes)}`} color={colors.secondary500} />
            </Flex>
          ))}
        </Grid.Item>
      </Grid.Root>
      {data.largest.length > 0 && (
        <Flex direction="column" alignItems="stretch" gap={1}>
          <Typography variant="sigma" textColor="neutral600">
            Largest files
          </Typography>
          {data.largest.map((file) => (
            <Flex key={file.documentId} gap={2}>
              <Ellipsis variant="pi" textColor="neutral800" style={{ flex: 1 }} title={file.name}>
                {file.name}
                <Typography variant="pi" textColor="neutral500">
                  {'  '}
                  {file.mime}
                </Typography>
              </Ellipsis>
              <Typography variant="pi" fontWeight="bold" textColor="neutral800">
                {bytes(file.bytes)}
              </Typography>
            </Flex>
          ))}
        </Flex>
      )}
    </Stack>
  );
}

export const MediaWidget = () => <StatsBody widget="media">{(data) => <Body data={data} />}</StatsBody>;
