import * as React from 'react';
import { Box, Flex, Typography } from '@strapi/design-system';
import { CheckCircle, WarningCircle } from '@strapi/icons';
import { styled } from 'styled-components';

import type { HealthStats } from '../../../shared/types';
import { Ellipsis, Stack, StatsBody, TextLink, n } from '../ui';

const Table = styled.div`
  display: grid;
  grid-template-columns: minmax(0, 1.4fr) repeat(3, minmax(0, 1fr));
  border: 1px solid ${({ theme }) => theme.colors.neutral200};
  border-radius: ${({ theme }) => theme.borderRadius};
  overflow: hidden;

  & > * {
    padding: ${({ theme }) => `${theme.spaces[1]} ${theme.spaces[3]}`};
    border-bottom: 1px solid ${({ theme }) => theme.colors.neutral150};
    display: flex;
    align-items: center;
    gap: ${({ theme }) => theme.spaces[1]};
    min-height: 3rem;
  }
  & > *:nth-last-child(-n + 4) {
    border-bottom: none;
  }
  & > .head {
    background: ${({ theme }) => theme.colors.neutral100};
    min-height: 2.6rem;
  }
`;

/** A count that is a problem when above zero: a check mark when clean. */
function Issue({ count, of }: { count: number | null; of?: number }) {
  if (count === null) {
    return (
      <Typography variant="pi" textColor="neutral400">
        n/a
      </Typography>
    );
  }
  if (count === 0) {
    return (
      <Flex gap={1} aria-label="none">
        <CheckCircle fill="success600" width="1.4rem" height="1.4rem" aria-hidden />
      </Flex>
    );
  }
  return (
    <Typography variant="omega" fontWeight="bold" textColor="warning700">
      {n(count)}
      {of !== undefined ? (
        <Typography variant="pi" textColor="neutral500" fontWeight="regular">
          {' '}/ {n(of)}
        </Typography>
      ) : null}
    </Typography>
  );
}

function Line({ ok, title, children }: { ok: boolean; title: string; children: React.ReactNode }) {
  return (
    <Flex gap={2} alignItems="flex-start">
      <Box paddingTop="2px" style={{ flex: 'none' }}>
        {ok ? (
          <CheckCircle fill="success600" width="1.4rem" height="1.4rem" aria-hidden />
        ) : (
          <WarningCircle fill="warning600" width="1.4rem" height="1.4rem" aria-hidden />
        )}
      </Box>
      <Flex direction="column" alignItems="stretch" minWidth={0} flex={1}>
        <Typography variant="omega" fontWeight="semiBold" textColor="neutral800">
          {title}
        </Typography>
        <Ellipsis variant="pi" textColor="neutral600">
          {children}
        </Ellipsis>
      </Flex>
    </Flex>
  );
}

function Body({ data }: { data: HealthStats }) {
  const cover = new Map(data.withoutCover.map((c) => [c.uid, c.count]));
  const single = data.singleLocale;
  const singleTotal = single?.types.reduce((a, t) => a + t.count, 0) ?? 0;
  const nav = data.navigation;
  const alt = data.altText;

  return (
    <Stack gap={3}>
      <Flex gap={2}>
        <Typography variant="delta" tag="p" textColor={data.issues ? 'warning700' : 'success700'}>
          {data.issues ? `${n(data.issues)} things to fix` : 'All clear'}
        </Typography>
        <Typography variant="pi" textColor="neutral600">
          in the latest version of each entry
        </Typography>
      </Flex>

      {data.seo.length > 0 && (
        <Table role="table" aria-label="SEO and media gaps per content type">
          <div className="head" role="columnheader">
            <Typography variant="sigma" textColor="neutral600">Type</Typography>
          </div>
          <div className="head" role="columnheader">
            <Typography variant="sigma" textColor="neutral600">Meta text</Typography>
          </div>
          <div className="head" role="columnheader">
            <Typography variant="sigma" textColor="neutral600">Share image</Typography>
          </div>
          <div className="head" role="columnheader">
            <Typography variant="sigma" textColor="neutral600">Cover</Typography>
          </div>
          {data.seo.map((row) => (
            <React.Fragment key={row.uid}>
              <div role="cell">
                <TextLink to={row.listUrl}>{row.label}</TextLink>
              </div>
              <div role="cell">
                <Issue count={row.missingMeta} of={row.entries} />
              </div>
              <div role="cell">
                <Issue count={row.missingShareImage} of={row.entries} />
              </div>
              <div role="cell">
                <Issue count={cover.has(row.uid) ? cover.get(row.uid)! : null} of={row.entries} />
              </div>
            </React.Fragment>
          ))}
        </Table>
      )}

      {single && (
        <Line ok={singleTotal === 0} title={singleTotal ? `${n(singleTotal)} entries in only one of ${single.locales} locales` : 'Every entry is translated'}>
          {single.types
            .filter((t) => t.count > 0)
            .map((t) => `${t.label} ${n(t.count)}/${n(t.documents)}`)
            .join(' · ') || `${single.locales} locales`}
        </Line>
      )}

      {alt && (
        <Line
          ok={alt.missing === 0}
          title={alt.missing ? `${n(alt.missing)} images without alternative text` : 'Every image has alternative text'}
        >
          {alt.missing ? (
            <>
              {`${n(alt.inUse)} used in content (a file name does not count) · `}
              <TextLink to={alt.url}>Describe them in the library</TextLink>
            </>
          ) : (
            `${n(alt.images)} images described`
          )}
        </Line>
      )}

      {nav && (
        <Line ok={nav.broken.length === 0} title={nav.broken.length ? `${n(nav.broken.length)} broken menu links` : 'Menu links resolve'}>
          {nav.broken.length
            ? nav.broken.map((item) => `${item.title} → ${item.path}`).join(' · ')
            : `${n(nav.checked)} internal links checked`}
        </Line>
      )}
    </Stack>
  );
}

export const HealthWidget = () => <StatsBody widget="health">{(data) => <Body data={data} />}</StatsBody>;
