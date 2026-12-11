/**
 * The Share panel: the form's public URL in each locale, a QR code of it
 * (generated in the browser, downloadable as SVG), and the iframe and
 * script embed snippets (packages/forms/SPEC.md §16 "Embedding").
 */
import * as React from 'react';

import { Alert, Box, Button, Field, Flex, SingleSelect, SingleSelectOption, Textarea, TextInput, Typography } from '@strapi/design-system';
import { Download } from '@strapi/icons';
import { useNotification } from '@strapi/strapi/admin';
import qrcode from 'qrcode-generator';

import { translate, type FormDefinition } from '@cms/forms';

import type { FormAdmin, SiteConfig } from '../api';
import { embedUrl, iframeSnippet, publicUrls, scriptSnippet, type ShareInput } from '../lib/share';
import { useT } from '../utils/i18n';

/** The modules of a QR code as one SVG path (one square per dark module). */
export function qrPath(text: string): { size: number; d: string } {
  const qr = qrcode(0, 'M');
  qr.addData(text, 'Byte');
  qr.make();
  const size = qr.getModuleCount();
  let d = '';
  for (let row = 0; row < size; row += 1) for (let col = 0; col < size; col += 1) if (qr.isDark(row, col)) d += `M${col} ${row}h1v1h-1z`;
  return { size, d };
}

function QrCode({ text, label, fileName }: { text: string; label: string; fileName: string }) {
  const { t } = useT();
  const { size, d } = React.useMemo(() => qrPath(text), [text]);
  const margin = 4;
  const box = size + margin * 2;
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${box} ${box}" width="512" height="512" shape-rendering="crispEdges"><rect width="${box}" height="${box}" fill="#fff"/><path transform="translate(${margin} ${margin})" fill="#000" d="${d}"/></svg>`;
  const download = () => {
    const url = URL.createObjectURL(new Blob([svg], { type: 'image/svg+xml' }));
    const link = document.createElement('a');
    link.href = url;
    link.download = fileName;
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };
  return (
    <Flex direction="column" alignItems="flex-start" gap={2}>
      <svg role="img" aria-label={label} viewBox={`0 0 ${box} ${box}`} width={180} height={180} shapeRendering="crispEdges" data-testid="share-qr">
        <rect width={box} height={box} fill="#fff" />
        <path transform={`translate(${margin} ${margin})`} fill="#000" d={d} />
      </svg>
      <Button variant="tertiary" size="S" startIcon={<Download />} onClick={download}>
        {t('share.qrDownload', 'Download the QR code (SVG)')}
      </Button>
    </Flex>
  );
}

function CopyField({ name, label, value, multiline, testId }: { name: string; label: string; value: string; multiline?: boolean; testId?: string }) {
  const { t } = useT();
  const { toggleNotification } = useNotification();
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(value);
      toggleNotification({ type: 'success', message: t('share.copied', 'Copied') });
    } catch {
      toggleNotification({ type: 'warning', message: t('share.copyFailed', 'Copy failed: select the text and copy it') });
    }
  };
  return (
    <Flex gap={2} alignItems="flex-end">
      <Box flex="1">
        <Field.Root name={name}>
          <Field.Label>{label}</Field.Label>
          {multiline ? <Textarea readOnly value={value} data-testid={testId} /> : <TextInput readOnly value={value} data-testid={testId} />}
        </Field.Root>
      </Box>
      <Button variant="secondary" onClick={() => void copy()} aria-label={t('share.copyLabel', 'Copy: {label}', { label })}>
        {t('share.copy', 'Copy')}
      </Button>
    </Flex>
  );
}

export function SharePanel({ form, definition, config }: { form: FormAdmin; definition: FormDefinition; config: SiteConfig | null }) {
  const { t } = useT();
  const [locale, setLocale] = React.useState(definition.defaultLocale);
  const siteUrl = (config?.siteUrl ?? '').replace(/\/+$/, '');
  const input: ShareInput = {
    siteUrl: siteUrl || 'https://example.com',
    slug: form.slug,
    locales: definition.locales,
    defaultLocale: definition.defaultLocale,
    access: form.access,
    accessToken: form.accessToken,
  };
  const urls = publicUrls(input);
  const current = urls.find((item) => item.locale === locale) ?? urls[0];
  const title = translate(form.title ?? '', locale, definition.defaultLocale) || form.name;

  return (
    <Flex direction="column" alignItems="stretch" gap={5} data-testid="share-panel">
      {!siteUrl && <Alert variant="warning" title={t('share.noSite', 'The site URL is not configured')}>{t('share.noSiteBody', 'Set CLIENT_URL on the Strapi server: the links below use a placeholder.')}</Alert>}
      {form.formStatus !== 'published' && (
        <Alert variant="default" title={t('share.notLive', 'Not live yet')}>
          {form.formStatus === 'closed' ? t('share.closed', 'The form is closed: visitors see its closed message.') : t('share.draft', 'Publish the form: until then these links answer “not found”.')}
        </Alert>
      )}
      {form.access === 'unlisted' && <Typography textColor="neutral600">{t('share.unlisted', 'Unlisted: only people with these links (they carry the secret token) can open the form. Regenerate the token in Settings to cut old links.')}</Typography>}
      {form.access === 'signed-in' && <Typography textColor="neutral600">{t('share.signedIn', 'Signed-in only: visitors are asked to sign in on the site first.')}</Typography>}

      <Box>
        <Typography variant="delta" tag="h2">{t('share.links', 'Links')}</Typography>
        <Flex direction="column" alignItems="stretch" gap={2} paddingTop={2}>
          {urls.map((item) => (
            <CopyField key={item.locale} name={`url-${item.locale}`} label={t('share.urlIn', 'Page ({locale})', { locale: item.locale.toUpperCase() })} value={item.url} testId={`share-url-${item.locale}`} />
          ))}
        </Flex>
      </Box>

      <Field.Root name="share-locale" width="240px">
        <Field.Label>{t('share.locale', 'Language of the QR code and the embed')}</Field.Label>
        <SingleSelect value={locale} onChange={(value: string | number) => setLocale(String(value))}>
          {definition.locales.map((code) => (
            <SingleSelectOption key={code} value={code}>{code.toUpperCase()}</SingleSelectOption>
          ))}
        </SingleSelect>
      </Field.Root>

      <Flex gap={6} alignItems="flex-start" wrap="wrap">
        <Box>
          <Typography variant="delta" tag="h2">{t('share.qr', 'QR code')}</Typography>
          <Box paddingTop={2}>
            <QrCode text={current.url} label={t('share.qrLabel', 'QR code of {url}', { url: current.url })} fileName={`${form.slug}-${locale}-qr.svg`} />
          </Box>
        </Box>
        <Box flex="1" style={{ minWidth: 320 }}>
          <Typography variant="delta" tag="h2">{t('share.embed', 'Embed on another site')}</Typography>
          <Flex direction="column" alignItems="stretch" gap={3} paddingTop={2}>
            <CopyField name="embed-script" label={t('share.script', 'Script (resizes to the form)')} value={scriptSnippet(input, locale)} multiline testId="share-script" />
            <CopyField name="embed-iframe" label={t('share.iframe', 'Iframe (fixed height)')} value={iframeSnippet(input, locale, title)} multiline testId="share-iframe" />
            <CopyField name="embed-url" label={t('share.embedUrl', 'Embed page URL')} value={embedUrl(input, locale)} />
          </Flex>
        </Box>
      </Flex>
    </Flex>
  );
}
