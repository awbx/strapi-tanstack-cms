/**
 * "Share" from the forms list: the Share panel in a modal. Loads the form
 * (its locales and secret link) and the site URL when opened; the module
 * itself is loaded on demand by the list.
 */
import { Button, Flex, Loader, Modal, Typography } from '@strapi/design-system';
import { Link } from 'react-router-dom';

import { PLUGIN_ID } from '../../../shared/constants';
import { apiErrorLines, useFormsPluginConfigQuery, useFormsPluginFormQuery } from '../lib/formsApi';
import { useT } from '../utils/i18n';
import { SharePanel } from './SharePanel';

export default function ShareModal({ formId, name, open, onOpenChange }: { formId: number; name: string; open: boolean; onOpenChange: (open: boolean) => void }) {
  const { t } = useT();
  const form = useFormsPluginFormQuery(formId, { skip: !open, refetchOnMountOrArgChange: true });
  const config = useFormsPluginConfigQuery(undefined, { skip: !open });

  return (
    <Modal.Root open={open} onOpenChange={onOpenChange}>
      <Modal.Content>
        <Modal.Header>
          <Modal.Title>{t('share.title', 'Share “{name}”', { name })}</Modal.Title>
        </Modal.Header>
        <Modal.Body>
          {form.data && !config.isLoading ? (
            <SharePanel form={form.data} definition={form.data.definition} config={config.data ?? null} embedded />
          ) : form.error ? (
            <Typography textColor="danger600">{apiErrorLines(form.error).join(' · ')}</Typography>
          ) : (
            <Flex justifyContent="center" padding={8}>
              <Loader>{t('common.loading', 'Loading…')}</Loader>
            </Flex>
          )}
        </Modal.Body>
        <Modal.Footer>
          <Modal.Close>
            <Button variant="tertiary">{t('common.close', 'Close')}</Button>
          </Modal.Close>
          <Button variant="secondary" tag={Link} to={`/plugins/${PLUGIN_ID}/forms/${formId}?tab=settings`}>
            {t('share.settings', 'Open the settings')}
          </Button>
        </Modal.Footer>
      </Modal.Content>
    </Modal.Root>
  );
}
