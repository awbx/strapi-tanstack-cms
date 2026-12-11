/**
 * The live preview in a modal (lazy-loaded with the preview renderer):
 * desktop or mobile width, in the editing language. It follows the
 * definition at a lower priority (`useDeferredValue`), so typing elsewhere
 * never waits for the preview to render; a crash inside it shows an error,
 * not a blank builder.
 */
import * as React from 'react';

import { Box, Flex, IconButton, Modal, Typography } from '@strapi/design-system';
import { Monitor, Phone } from '@strapi/icons';

import { translate } from '@cms/forms';

import { ErrorBoundary } from '../components/ErrorBoundary';
import { useBuilder, useEditor } from '../builder/store';
import { useT } from '../utils/i18n';
import { Preview } from './Preview';

export default function PreviewModal({ open, onOpenChange, title }: { open: boolean; onOpenChange: (open: boolean) => void; title: unknown }) {
  const { t } = useT();
  const { locale } = useEditor();
  const live = useBuilder((state) => state.definition);
  const definition = React.useDeferredValue(live);
  const [device, setDevice] = React.useState<'desktop' | 'mobile'>('desktop');
  const heading = translate((title ?? '') as never, locale, definition.defaultLocale);
  return (
    <Modal.Root open={open} onOpenChange={onOpenChange}>
      <Modal.Content style={{ width: 'min(96rem, 94vw)', maxWidth: 'none' }}>
        <Modal.Header>
          <Flex justifyContent="space-between" gap={4} width="100%">
            <Modal.Title>{t('builder.previewTitle', 'Preview ({locale})', { locale: locale.toUpperCase() })}</Modal.Title>
            <Flex gap={1} role="group" aria-label={t('builder.device', 'Screen size')}>
              <IconButton label={t('builder.desktop', 'Desktop')} aria-pressed={device === 'desktop'} variant={device === 'desktop' ? 'secondary' : 'ghost'} onClick={() => setDevice('desktop')}>
                <Monitor />
              </IconButton>
              <IconButton label={t('builder.mobile', 'Mobile')} aria-pressed={device === 'mobile'} variant={device === 'mobile' ? 'secondary' : 'ghost'} onClick={() => setDevice('mobile')}>
                <Phone />
              </IconButton>
            </Flex>
          </Flex>
        </Modal.Header>
        <Modal.Body>
          <Flex direction="column" alignItems="stretch" gap={4}>
            <Typography variant="pi" textColor="neutral600">
              {t('builder.previewHint', 'Preview in {locale}: conditions, steps, calculations and checks work as on the site. Nothing is sent.', { locale: locale.toUpperCase() })}
            </Typography>
            <Box background="neutral100" padding={6} hasRadius>
              <ErrorBoundary label={t('builder.previewCrashed', 'The preview stopped working')} resetKey={definition}>
                <Preview definition={definition} locale={locale} device={device} title={heading} />
              </ErrorBoundary>
            </Box>
          </Flex>
        </Modal.Body>
      </Modal.Content>
    </Modal.Root>
  );
}
