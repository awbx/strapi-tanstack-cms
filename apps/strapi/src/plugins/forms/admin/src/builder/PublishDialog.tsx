/**
 * Publishing: what changes against the published version (fields added,
 * removed, relabelled…; `diffDefinitions`), then POST …/publish. Old
 * submissions keep the version they were sent against.
 */
import * as React from 'react';

import { Badge, Box, Button, Flex, Modal, Typography } from '@strapi/design-system';
import { useFetchClient } from '@strapi/strapi/admin';

import type { FormDefinition } from '@cms/forms';

import { API } from '../api';
import { diffDefinitions, type ChangeKind, type DefinitionDiff } from '../lib/diff';
import { useT, type Translate } from '../utils/i18n';

const kindLabel = (t: Translate, kind: ChangeKind) =>
  ({
    added: t('diff.added', 'Added'),
    removed: t('diff.removed', 'Removed'),
    type: t('diff.type', 'Type changed'),
    label: t('diff.label', 'Label changed'),
    required: t('diff.required', 'Required changed'),
    options: t('diff.options', 'Options changed'),
    texts: t('diff.texts', 'Option labels changed'),
    validation: t('diff.validation', 'Limits changed'),
    logic: t('diff.logic', 'Conditions changed'),
    moved: t('diff.moved', 'Fields reordered'),
  })[kind];

const VARIANT: Partial<Record<ChangeKind, 'success' | 'danger' | 'warning' | 'secondary'>> = { added: 'success', removed: 'danger', type: 'warning', required: 'warning' };

interface Props {
  formId: number;
  version: number;
  definition: FormDefinition;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Saves pending changes, then publishes. */
  onPublish: () => Promise<void>;
  blocked: boolean;
}

export function PublishDialog({ formId, version, definition, open, onOpenChange, onPublish, blocked }: Props) {
  const { t } = useT();
  const { get } = useFetchClient();
  const [diff, setDiff] = React.useState<DefinitionDiff | null>(null);
  const [busy, setBusy] = React.useState(false);

  React.useEffect(() => {
    if (!open) return;
    setDiff(null);
    if (!version) {
      setDiff(diffDefinitions(null, definition));
      return;
    }
    get<{ data: { definition: FormDefinition } }>(`${API}/forms/${formId}/versions/${version}`)
      .then(({ data }) => setDiff(diffDefinitions(data.data.definition, definition)))
      .catch(() => setDiff(diffDefinitions(null, definition)));
  }, [open, formId, version, definition, get]);

  return (
    <Modal.Root open={open} onOpenChange={onOpenChange}>
      <Modal.Content>
        <Modal.Header>
          <Modal.Title>{version ? t('publish.titleNew', 'Publish version {n}', { n: version + 1 }) : t('publish.titleFirst', 'Publish the form')}</Modal.Title>
        </Modal.Header>
        <Modal.Body>
          {!diff ? (
            <Typography>{t('publish.loading', 'Comparing with the published version…')}</Typography>
          ) : diff.same ? (
            <Typography>{t('publish.same', 'Nothing changed since version {n}: publishing reopens the form if it was closed.', { n: version })}</Typography>
          ) : (
            <Flex direction="column" alignItems="stretch" gap={2} data-testid="publish-diff">
              <Typography>{version ? t('publish.changes', 'Changes since version {n}:', { n: version }) : t('publish.firstFields', 'The form goes live with these fields:')}</Typography>
              {diff.fields.map((change, index) => (
                <Flex key={index} gap={2}>
                  <Badge variant={VARIANT[change.kind] ?? 'secondary'}>{kindLabel(t, change.kind)}</Badge>
                  <Typography fontWeight="semiBold">{change.label}</Typography>
                  {change.path && <Typography variant="pi" textColor="neutral600">{change.path}</Typography>}
                  {change.detail && <Typography variant="pi">{change.detail}</Typography>}
                </Flex>
              ))}
              {diff.steps && <Typography>{t('publish.steps', 'Steps: {from} → {to}', { from: diff.steps.from || 1, to: diff.steps.to || 1 })}</Typography>}
              {diff.locales && (
                <Typography>
                  {t('publish.locales', 'Languages: +{added} −{removed}', { added: diff.locales.added.join(', ') || '0', removed: diff.locales.removed.join(', ') || '0' })}
                </Typography>
              )}
              {diff.settings && <Typography>{t('publish.settings', 'Buttons and progress settings changed.')}</Typography>}
              {diff.layout && <Typography>{t('publish.layout', 'Texts, layout or skip logic changed.')}</Typography>}
              {version > 0 && (
                <Box paddingTop={2}>
                  <Typography variant="pi" textColor="neutral600">{t('publish.keep', 'Submissions already received keep version {n}; removed fields stay in their answers and exports.', { n: version })}</Typography>
                </Box>
              )}
            </Flex>
          )}
          {blocked && (
            <Box paddingTop={3}>
              <Typography textColor="danger600">{t('publish.blocked', 'The definition has errors: fix them (JSON tab) before publishing.')}</Typography>
            </Box>
          )}
        </Modal.Body>
        <Modal.Footer>
          <Modal.Close>
            <Button variant="tertiary">{t('common.cancel', 'Cancel')}</Button>
          </Modal.Close>
          <Button
            loading={busy}
            disabled={blocked || !diff}
            onClick={async () => {
              setBusy(true);
              try {
                await onPublish();
                onOpenChange(false);
              } finally {
                setBusy(false);
              }
            }}
          >
            {t('publish.confirm', 'Publish')}
          </Button>
        </Modal.Footer>
      </Modal.Content>
    </Modal.Root>
  );
}
