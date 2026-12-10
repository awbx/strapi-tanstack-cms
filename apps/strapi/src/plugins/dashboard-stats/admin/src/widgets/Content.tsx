import * as React from 'react';
import { Flex, Typography } from '@strapi/design-system';
import { styled } from 'styled-components';

import type { ContentStats, ContentTypeStats } from '../../../shared/types';
import { Legend, SegmentBar, Stack, StatsBody, TextLink, n, useColors } from '../ui';

const Rows = styled.div`
  display: grid;
  grid-template-columns: minmax(8rem, 1fr) 5.6rem minmax(12rem, 2.6fr) minmax(8rem, 1.1fr);
  align-items: stretch;

  & > * {
    display: flex;
    flex-direction: column;
    justify-content: center;
    padding: ${({ theme }) => `${theme.spaces[2]} ${theme.spaces[4]} ${theme.spaces[2]} 0`};
    border-bottom: 1px solid ${({ theme }) => theme.colors.neutral150};
    min-width: 0;
  }
  & > :nth-child(4n + 2) {
    align-items: flex-end;
  }
  & > :nth-child(4n) {
    padding-right: 0;
    flex-direction: row;
    flex-wrap: wrap;
    align-items: center;
    justify-content: flex-start;
    gap: ${({ theme }) => theme.spaces[3]};
  }
  & > .head {
    padding-top: 0;
    border-bottom-color: ${({ theme }) => theme.colors.neutral200};
  }
  & > *:nth-last-child(-n + 4) {
    border-bottom: none;
  }
`;

function statusSegments(type: Pick<ContentTypeStats, 'published' | 'modified' | 'draft'>, colors: Record<string, string>) {
  return [
    { label: 'Published', value: type.published, color: colors.success500 },
    { label: 'Modified', value: type.modified, color: colors.warning500 },
    { label: 'Draft', value: type.draft, color: colors.neutral300 },
  ];
}

function Body({ data }: { data: ContentStats }) {
  const colors = useColors();
  const totals = data.types.reduce(
    (acc, t) => ({ published: acc.published + t.published, modified: acc.modified + t.modified, draft: acc.draft + t.draft }),
    { published: 0, modified: 0, draft: 0 },
  );
  const multilingual = data.locales.length > 1;

  return (
    <Stack gap={3}>
      <Legend items={statusSegments(totals, colors)} />
      <Rows role="table" aria-label="Entries per content type">
        <Typography className="head" variant="sigma" textColor="neutral600" role="columnheader">
          Type
        </Typography>
        <Typography className="head" variant="sigma" textColor="neutral600" role="columnheader" textAlign="right">
          Entries
        </Typography>
        <Typography className="head" variant="sigma" textColor="neutral600" role="columnheader">
          Status
        </Typography>
        <Typography className="head" variant="sigma" textColor="neutral600" role="columnheader">
          {multilingual ? 'Per locale' : 'Documents'}
        </Typography>
        {data.types.map((type) => (
          <React.Fragment key={type.uid}>
            <div role="cell">
              <TextLink to={type.listUrl}>{type.label}</TextLink>
            </div>
            <Typography role="cell" variant="omega" fontWeight="bold" textColor="neutral800" textAlign="right">
              {n(type.entries)}
            </Typography>
            <Flex role="cell" direction="column" alignItems="stretch" gap={1}>
              <SegmentBar segments={statusSegments(type, colors)} />
              <Typography variant="pi" textColor="neutral600">
                {type.draftAndPublish
                  ? `${n(type.published)} published · ${n(type.modified)} modified · ${n(type.draft)} draft`
                  : 'No drafts (always live)'}
              </Typography>
            </Flex>
            <Flex role="cell" gap={2} wrap="wrap">
              {multilingual && type.localized ? (
                data.locales.map((locale) => (
                  <Typography key={locale.code} variant="pi" textColor={type.byLocale[locale.code]?.entries ? 'neutral700' : 'neutral400'}>
                    <Typography variant="pi" fontWeight="bold" textColor="inherit">
                      {locale.code.toUpperCase()}
                    </Typography>{' '}
                    {n(type.byLocale[locale.code]?.entries ?? 0)}
                  </Typography>
                ))
              ) : (
                <Typography variant="pi" textColor="neutral600">
                  {n(type.documents)} document{type.documents === 1 ? '' : 's'}
                </Typography>
              )}
            </Flex>
          </React.Fragment>
        ))}
      </Rows>
    </Stack>
  );
}

export const ContentWidget = () => <StatsBody widget="content">{(data) => <Body data={data} />}</StatsBody>;
