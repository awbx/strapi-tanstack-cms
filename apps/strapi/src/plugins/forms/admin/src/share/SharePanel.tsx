/**
 * The Share panel: the form's public URL in each locale (copy, open), a QR
 * code of it (loaded on demand, downloadable as SVG or PNG), and the script
 * and iframe embed snippets (packages/forms/SPEC.md §16 "Embedding").
 * In the builder's Share tab as cards, in the forms list's Share modal flat
 * (`embedded`).
 */
import * as React from 'react';

import { Alert, Box, Button, Field, Flex, Grid, IconButton, Loader, SingleSelect, SingleSelectOption, Tabs, TextInput, Typography } from '@strapi/design-system';
import { Duplicate, ExternalLink } from '@strapi/icons';
import { useClipboard, useNotification } from '@strapi/strapi/admin';

import { translate, type FormDefinition } from '@cms/forms';

import type { FormAdmin, SiteConfig } from '../api';
import { embedUrl, iframeSnippet, publicUrls, scriptSnippet, type ShareInput } from '../lib/share';
import { useT } from '../utils/i18n';

const QrCode = React.lazy(() => import('./QrCode'));

/** Copies a text, with the admin's notification (like the Content Manager's "copy document ID"). */
function useCopy() {
  const { t } = useT();
  const { copy } = useClipboard();
  const { toggleNotification } = useNotification();
  return React.useCallback(
    async (value: string) => {
      const done = await copy(value);
      toggleNotification(done ? { type: 'success', message: t('share.copied', 'Copied') } : { type: 'warning', message: t('share.copyFailed', 'Copy failed: select the text and copy it') });
    },
    [copy, toggleNotification, t],
  );
}

function Card({ title, description, embedded, action, children, testId }: { title: string; description?: string; embedded?: boolean; action?: React.ReactNode; children: React.ReactNode; testId?: string }) {
  const content = (
    <Flex direction="column" alignItems="stretch" gap={4} data-testid={testId}>
      <Flex justifyContent="space-between" alignItems="flex-start" gap={4}>
        <Flex direction="column" alignItems="flex-start" gap={1}>
          <Typography variant="delta" tag="h2">{title}</Typography>
          {description && <Typography variant="pi" textColor="neutral600">{description}</Typography>}
        </Flex>
        {action}
      </Flex>
      {children}
    </Flex>
  );
  if (embedded) return content;
  return (
    <Box background="neutral0" hasRadius shadow="tableShadow" paddingTop={6} paddingBottom={6} paddingLeft={7} paddingRight={7} height="100%">
      {content}
    </Box>
  );
}

/** A read-only URL with copy and open buttons. */
function UrlField({ name, label, value, testId }: { name: string; label: string; value: string; testId?: string }) {
  const { t } = useT();
  const copy = useCopy();
  return (
    <Field.Root name={name}>
      <Field.Label>{label}</Field.Label>
      <Flex gap={2}>
        <Box flex="1">
          <TextInput readOnly value={value} data-testid={testId} onFocus={(event: React.FocusEvent<HTMLInputElement>) => event.currentTarget.select()} />
        </Box>
        <IconButton label={t('share.copyLabel', 'Copy: {label}', { label })} onClick={() => void copy(value)} size="L">
          <Duplicate />
        </IconButton>
        <IconButton tag="a" href={value} target="_blank" rel="noreferrer" label={t('share.open', 'Open: {label}', { label })} size="L">
          <ExternalLink />
        </IconButton>
      </Flex>
    </Field.Root>
  );
}

/** A snippet in a read-only code block, with a copy button. */
function CodeBlock({ label, value, testId }: { label: string; value: string; testId?: string }) {
  const { t } = useT();
  const copy = useCopy();
  return (
    <Flex direction="column" alignItems="stretch" gap={2}>
      <Box background="neutral100" borderColor="neutral200" hasRadius padding={4}>
        <Typography tag="pre" variant="pi" textColor="neutral800" data-testid={testId} aria-label={label} style={{ margin: 0, whiteSpace: 'pre-wrap', wordBreak: 'break-all', fontFamily: 'ui-monospace, SFMono-Regular, Menlo, Consolas, monospace' }}>
          <code>{value}</code>
        </Typography>
      </Box>
      <Flex justifyContent="flex-end">
        <Button variant="secondary" size="S" startIcon={<Duplicate />} onClick={() => void copy(value)} aria-label={t('share.copyLabel', 'Copy: {label}', { label })}>
          {t('share.copy', 'Copy')}
        </Button>
      </Flex>
    </Flex>
  );
}

export function SharePanel({ form, definition, config, embedded }: { form: FormAdmin; definition: FormDefinition; config: SiteConfig | null; embedded?: boolean }) {
  const { t } = useT();
  const [locale, setLocale] = React.useState(definition.defaultLocale);
  const siteUrl = (config?.siteUrl ?? '').replace(/\/+$/, '');
  const input: ShareInput = React.useMemo(
    () => ({
      siteUrl: siteUrl || 'https://example.com',
      slug: form.slug,
      locales: definition.locales,
      defaultLocale: definition.defaultLocale,
      access: form.access,
      accessToken: form.accessToken,
    }),
    [siteUrl, form.slug, form.access, form.accessToken, definition.locales, definition.defaultLocale],
  );
  const urls = React.useMemo(() => publicUrls(input), [input]);
  const current = urls.find((item) => item.locale === locale) ?? urls[0];
  const title = translate(form.title ?? '', locale, definition.defaultLocale) || form.name;

  const accessNote =
    form.access === 'unlisted'
      ? t('share.unlisted', 'Unlisted: only people with these links (they carry the secret token) can open the form. Regenerate the token in Settings to cut old links.')
      : form.access === 'signed-in'
        ? t('share.signedIn', 'Signed-in only: visitors are asked to sign in on the site first.')
        : t('share.public', 'Public: anyone with the link can answer, and the form is listed in the sitemap.');

  const localePicker =
    definition.locales.length > 1 ? (
      <Box width="12rem">
        <SingleSelect size="S" aria-label={t('share.locale', 'Language of the QR code and the embed')} value={locale} onChange={(value: string | number) => setLocale(String(value))}>
          {definition.locales.map((code) => (
            <SingleSelectOption key={code} value={code}>
              {code.toUpperCase()}
            </SingleSelectOption>
          ))}
        </SingleSelect>
      </Box>
    ) : null;

  return (
    <Flex direction="column" alignItems="stretch" gap={embedded ? 6 : 4} data-testid="share-panel">
      {(!siteUrl || form.formStatus !== 'published') && (
        <Flex direction="column" alignItems="stretch" gap={2}>
          {!siteUrl && (
            <Alert variant="warning" title={t('share.noSite', 'The site URL is not configured')} closeLabel={t('common.close', 'Close')}>
              {t('share.noSiteBody', 'Set CLIENT_URL on the Strapi server: the links below use a placeholder.')}
            </Alert>
          )}
          {form.formStatus !== 'published' && (
            <Alert variant="default" title={t('share.notLive', 'Not live yet')} closeLabel={t('common.close', 'Close')}>
              {form.formStatus === 'closed' ? t('share.closed', 'The form is closed: visitors see its closed message.') : t('share.draft', 'Publish the form: until then these links answer “not found”.')}
            </Alert>
          )}
        </Flex>
      )}

      <Card embedded={embedded} title={t('share.links', 'Links')} description={accessNote}>
        <Flex direction="column" alignItems="stretch" gap={4}>
          {urls.map((item) => (
            <UrlField key={item.locale} name={`url-${item.locale}`} label={t('share.urlIn', 'Page ({locale})', { locale: item.locale.toUpperCase() })} value={item.url} testId={`share-url-${item.locale}`} />
          ))}
        </Flex>
      </Card>

      <Grid.Root gap={embedded ? 6 : 4}>
        <Grid.Item col={8} s={12} direction="column" alignItems="stretch">
          <Card embedded={embedded} title={t('share.embed', 'Embed on another site')} description={t('share.embedHint', 'Paste one of these where the form should appear.')} action={localePicker}>
            <Tabs.Root defaultValue="script">
              <Tabs.List aria-label={t('share.embed', 'Embed on another site')}>
                <Tabs.Trigger value="script">{t('share.scriptTab', 'Script')}</Tabs.Trigger>
                <Tabs.Trigger value="iframe">{t('share.iframeTab', 'Iframe')}</Tabs.Trigger>
                <Tabs.Trigger value="url">{t('share.urlTab', 'Embed URL')}</Tabs.Trigger>
              </Tabs.List>
              <Box paddingTop={4}>
                <Tabs.Content value="script">
                  <Flex direction="column" alignItems="stretch" gap={2}>
                    <Typography variant="pi" textColor="neutral600">{t('share.script', 'Script (resizes to the form)')}</Typography>
                    <CodeBlock label={t('share.script', 'Script (resizes to the form)')} value={scriptSnippet(input, locale)} testId="share-script" />
                  </Flex>
                </Tabs.Content>
                <Tabs.Content value="iframe">
                  <Flex direction="column" alignItems="stretch" gap={2}>
                    <Typography variant="pi" textColor="neutral600">{t('share.iframe', 'Iframe (fixed height)')}</Typography>
                    <CodeBlock label={t('share.iframe', 'Iframe (fixed height)')} value={iframeSnippet(input, locale, title)} testId="share-iframe" />
                  </Flex>
                </Tabs.Content>
                <Tabs.Content value="url">
                  <UrlField name="embed-url" label={t('share.embedUrl', 'Embed page URL')} value={embedUrl(input, locale)} testId="share-embed-url" />
                </Tabs.Content>
              </Box>
            </Tabs.Root>
          </Card>
        </Grid.Item>
        <Grid.Item col={4} s={12} direction="column" alignItems="stretch">
          <Card embedded={embedded} title={t('share.qr', 'QR code')} description={t('share.qrHint', 'For posters and flyers: it opens the {locale} page.', { locale: locale.toUpperCase() })}>
            <React.Suspense
              fallback={
                <Flex justifyContent="center" padding={6}>
                  <Loader small>{t('common.loading', 'Loading…')}</Loader>
                </Flex>
              }
            >
              <QrCode text={current.url} label={t('share.qrLabel', 'QR code of {url}', { url: current.url })} fileName={`${form.slug}-${locale}-qr`} />
            </React.Suspense>
          </Card>
        </Grid.Item>
      </Grid.Root>
    </Flex>
  );
}
