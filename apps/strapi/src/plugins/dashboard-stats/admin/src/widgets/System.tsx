import * as React from 'react';
import { Badge, Flex, Typography } from '@strapi/design-system';
import { styled } from 'styled-components';

import type { SystemStats } from '../../../shared/types';
import { Section, Stack, StatsBody, TextLink, ago, duration } from '../ui';

const Facts = styled.dl`
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(13rem, 1fr));
  gap: ${({ theme }) => `${theme.spaces[2]} ${theme.spaces[4]}`};
  margin: 0;

  & > div {
    min-width: 0;
  }
  & dt,
  & dd {
    margin: 0;
  }
`;

function Fact({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div>
      <dt>
        <Typography variant="pi" textColor="neutral600">
          {label}
        </Typography>
      </dt>
      <dd>
        <Typography variant="omega" fontWeight="semiBold" textColor="neutral800" ellipsis>
          {children}
        </Typography>
      </dd>
    </div>
  );
}

function Body({ data }: { data: SystemStats }) {
  const tokens = data.apiTokens;
  return (
    <Stack gap={3}>
      <Facts>
        <Fact label="Strapi">{data.strapiVersion}</Fact>
        <Fact label="Node.js">{data.nodeVersion}</Fact>
        <Fact label="Environment">{data.environment}</Fact>
        <Fact label="Database">{data.database}</Fact>
        <Fact label="Uptime">{duration(data.uptimeSeconds)}</Fact>
        <Fact label="Release">{data.appVersion ?? 'dev'}</Fact>
        <Fact label="Uploads">{data.providers.upload}</Fact>
        <Fact label="Email">{data.providers.email}</Fact>
      </Facts>

      <Section title="Features">
        <Flex gap={2} wrap="wrap" alignItems="center">
          {data.features.filter((f) => f.enabled).map((f) => (
            <Badge key={f.key} size="S" variant="success">
              {f.label}
              {f.detail ? `: ${f.detail}` : ''}
            </Badge>
          ))}
          {data.features.some((f) => !f.enabled) && (
            <Typography variant="pi" textColor="neutral600">
              Off: {data.features.filter((f) => !f.enabled).map((f) => f.label).join(', ')}
            </Typography>
          )}
        </Flex>
      </Section>

      {tokens && (
        <Section title="API tokens" aside={<TextLink to={tokens.url}>{tokens.total} total</TextLink>}>
          {tokens.expiringSoon.length === 0 && tokens.expired.length === 0 ? (
            <Typography variant="pi" textColor="neutral600">
              None expire within 30 days.
            </Typography>
          ) : (
            <Flex direction="column" alignItems="stretch" gap={1}>
              {tokens.expiringSoon.map((t) => (
                <Typography key={`soon-${t.name}`} variant="pi" textColor="warning700">
                  <strong>{t.name}</strong> expires {ago(t.expiresAt)}
                </Typography>
              ))}
              {tokens.expired.map((t) => (
                <Typography key={`expired-${t.name}`} variant="pi" textColor="danger700">
                  <strong>{t.name}</strong> expired {ago(t.expiresAt)}
                </Typography>
              ))}
            </Flex>
          )}
        </Section>
      )}
    </Stack>
  );
}

export const SystemWidget = () => <StatsBody widget="system">{(data) => <Body data={data} />}</StatsBody>;
