/**
 * The form's webhooks: a small table (address, state, secret) with a modal
 * to add or edit one (URL, on / off, signing secret shown on demand, copied,
 * rotated), and the delivery log with retry. Changes go into the settings
 * being edited and are saved with them.
 *
 * Users who may not change webhooks get `{ id, host, enabled }` only: they
 * see where submissions go, not the URL or the secret.
 */
import * as React from 'react';

import { Badge, Box, Button, Dialog, Field, Flex, Grid, IconButton, Modal, Status, Table, Tbody, Td, TextInput, Th, Thead, Toggle, Tr, Typography, VisuallyHidden } from '@strapi/design-system';
import { ArrowClockwise, Duplicate, Eye, EyeStriked, Pencil, Plus, Trash } from '@strapi/icons';
import { ConfirmDialog, useClipboard, useNotification } from '@strapi/strapi/admin';

import { formatDate, randomSecret, type Webhook } from '../api';
import { apiErrorLines, useFormsPluginDeliveriesQuery, useFormsPluginRetryDeliveryMutation } from '../lib/formsApi';
import { useT } from '../utils/i18n';

export const MAX_WEBHOOKS = 10;

const hostOf = (hook: Webhook) => {
  if (hook.host) return hook.host;
  try {
    return new URL(hook.url).host;
  } catch {
    return hook.url;
  }
};

export function WebhookTable({ webhooks, disabled, errors, onChange }: { webhooks: Webhook[]; disabled: boolean; errors: Record<string, string>; onChange: (next: Webhook[]) => void }) {
  const { t } = useT();
  const [editing, setEditing] = React.useState<{ index: number | null; hook: Webhook } | null>(null);
  const [removing, setRemoving] = React.useState<number | null>(null);
  const restricted = webhooks.some((hook) => hook.url === undefined && hook.host !== undefined);

  if (!webhooks.length) {
    return (
      <Box background="neutral100" hasRadius padding={6}>
        <Flex direction="column" gap={3}>
          <Typography textColor="neutral600">{t('settings.noWebhooks', 'No webhook: submissions are only stored and emailed.')}</Typography>
          {!disabled && (
            <Button variant="secondary" startIcon={<Plus />} onClick={() => setEditing({ index: null, hook: { url: '', enabled: true } })}>
              {t('settings.addWebhook', 'Add a webhook')}
            </Button>
          )}
        </Flex>
        {editing && <WebhookModal editing={editing} onClose={() => setEditing(null)} onApply={(hook) => onChange([...webhooks, hook])} />}
      </Box>
    );
  }

  return (
    <Flex direction="column" alignItems="stretch" gap={3}>
      <Table colCount={4} rowCount={webhooks.length + 1}>
        <Thead>
          <Tr>
            <Th><Typography variant="sigma" textColor="neutral600">{t('settings.webhookUrlColumn', 'Address')}</Typography></Th>
            <Th><Typography variant="sigma" textColor="neutral600">{t('list.status', 'Status')}</Typography></Th>
            <Th><Typography variant="sigma" textColor="neutral600">{t('settings.secret', 'Signing secret')}</Typography></Th>
            <Th><VisuallyHidden>{t('list.actions', 'Actions')}</VisuallyHidden></Th>
          </Tr>
        </Thead>
        <Tbody>
          {webhooks.map((hook, index) => {
            const error = Object.entries(errors).find(([key]) => key === `webhooks.${index}` || key.startsWith(`webhooks.${index}.`))?.[1];
            return (
              <Tr key={hook.id ?? `new-${index}`} data-testid={`webhook-${index}`}>
                <Td>
                  <Flex direction="column" alignItems="flex-start" maxWidth="40rem">
                    <Typography textColor="neutral800" fontWeight="semiBold" ellipsis maxWidth="100%">{hostOf(hook) || '—'}</Typography>
                    {!restricted && hook.url && <Typography variant="pi" textColor="neutral600" ellipsis maxWidth="100%">{hook.url}</Typography>}
                    {error && <Typography variant="pi" textColor="danger600">{error}</Typography>}
                  </Flex>
                </Td>
                <Td>
                  <Status variant={hook.enabled === false ? 'neutral' : 'success'} size="S" maxWidth="min-content">
                    <Typography tag="span" variant="omega" fontWeight="bold">{hook.enabled === false ? t('settings.webhookDisabled', 'Disabled') : t('settings.webhookEnabled', 'Enabled')}</Typography>
                  </Status>
                </Td>
                <Td>
                  {restricted ? <Typography textColor="neutral600">—</Typography> : hook.secret ? <Badge>{t('settings.secretSet', 'Set')}</Badge> : <Typography variant="pi" textColor="neutral600">{t('settings.secretOnSave', 'Generated on save')}</Typography>}
                </Td>
                <Td>
                  {!disabled && !restricted && (
                    <Flex gap={1} justifyContent="flex-end">
                      <IconButton variant="ghost" label={t('settings.editWebhook', 'Edit the webhook to {host}', { host: hostOf(hook) || '…' })} onClick={() => setEditing({ index, hook })}>
                        <Pencil />
                      </IconButton>
                      <IconButton variant="ghost" label={t('settings.removeWebhookTo', 'Remove the webhook to {host}', { host: hostOf(hook) || '…' })} onClick={() => setRemoving(index)}>
                        <Trash />
                      </IconButton>
                    </Flex>
                  )}
                </Td>
              </Tr>
            );
          })}
        </Tbody>
      </Table>
      {!disabled && !restricted && (
        <Box>
          <Button variant="secondary" size="S" startIcon={<Plus />} disabled={webhooks.length >= MAX_WEBHOOKS} onClick={() => setEditing({ index: null, hook: { url: '', enabled: true } })}>
            {t('settings.addWebhook', 'Add a webhook')}
          </Button>
        </Box>
      )}
      {editing && (
        <WebhookModal
          editing={editing}
          onClose={() => setEditing(null)}
          onApply={(hook) => onChange(editing.index === null ? [...webhooks, hook] : webhooks.map((item, at) => (at === editing.index ? hook : item)))}
        />
      )}
      <Dialog.Root open={removing !== null} onOpenChange={(open: boolean) => !open && setRemoving(null)}>
        <ConfirmDialog
          title={t('settings.removeWebhookTitle', 'Remove this webhook?')}
          onConfirm={() => {
            if (removing !== null) onChange(webhooks.filter((_hook, at) => at !== removing));
            setRemoving(null);
          }}
        >
          {t('settings.removeWebhookBody', 'Submissions stop being sent to {host} once you save the settings.', { host: removing !== null && webhooks[removing] ? hostOf(webhooks[removing]) : '' })}
        </ConfirmDialog>
      </Dialog.Root>
    </Flex>
  );
}

function WebhookModal({ editing, onClose, onApply }: { editing: { index: number | null; hook: Webhook }; onClose: () => void; onApply: (hook: Webhook) => void }) {
  const { t } = useT();
  const { copy } = useClipboard();
  const { toggleNotification } = useNotification();
  const [hook, setHook] = React.useState<Webhook>(editing.hook);
  const [reveal, setReveal] = React.useState(false);
  const [rotating, setRotating] = React.useState(false);
  const [touched, setTouched] = React.useState(false);
  const secret = hook.secret ?? '';
  const urlError = touched && !/^https?:\/\/[^\s/]+/i.test(hook.url.trim()) ? t('settings.webhookUrlInvalid', 'A full URL, starting with https://') : undefined;

  const rotate = () => {
    setHook((current) => ({ ...current, secret: randomSecret() }));
    setReveal(true);
  };

  return (
    <Modal.Root open onOpenChange={(open: boolean) => !open && onClose()}>
      <Modal.Content>
        <form
          noValidate
          onSubmit={(event) => {
            event.preventDefault();
            setTouched(true);
            if (!/^https?:\/\/[^\s/]+/i.test(hook.url.trim())) return;
            onApply({ ...hook, url: hook.url.trim() });
            onClose();
          }}
        >
          <Modal.Header>
            <Modal.Title>{editing.index === null ? t('settings.addWebhook', 'Add a webhook') : t('settings.editWebhookTitle', 'Edit the webhook')}</Modal.Title>
          </Modal.Header>
          <Modal.Body>
            <Grid.Root gap={4}>
              <Grid.Item col={12} direction="column" alignItems="stretch">
                <Field.Root name="webhook-url" required error={urlError} hint={t('settings.webhookUrlHint', 'A public https address. Each accepted submission is POSTed to it as JSON.')}>
                  <Field.Label>{t('settings.webhookUrl', 'URL (https, public address)')}</Field.Label>
                  <TextInput autoFocus value={hook.url} placeholder="https://example.com/hooks/forms" onBlur={() => setTouched(true)} onChange={(event: React.ChangeEvent<HTMLInputElement>) => setHook({ ...hook, url: event.target.value })} />
                  <Field.Hint />
                  <Field.Error />
                </Field.Root>
              </Grid.Item>
              <Grid.Item col={12} direction="column" alignItems="stretch">
                <Field.Root name="webhook-enabled" hint={t('settings.webhookEnabledHint', 'Off: nothing is sent, the address is kept.')}>
                  <Field.Label>{t('settings.webhookEnabled', 'Enabled')}</Field.Label>
                  <Toggle onLabel={t('inputs.on', 'Yes')} offLabel={t('inputs.off', 'No')} checked={hook.enabled !== false} onChange={(event: React.ChangeEvent<HTMLInputElement>) => setHook({ ...hook, enabled: event.target.checked })} />
                  <Field.Hint />
                </Field.Root>
              </Grid.Item>
              <Grid.Item col={12} direction="column" alignItems="stretch">
                <Field.Root name="webhook-secret" hint={secret ? t('settings.secretHint', 'Signs each delivery (x-cms-signature header, SPEC.md §14). The receiving side checks it.') : t('settings.secretNew', 'A secret is generated when you save.')}>
                  <Field.Label>{t('settings.secret', 'Signing secret')}</Field.Label>
                  <Flex gap={2}>
                    <Box flex="1">
                      <TextInput
                        readOnly
                        type={reveal ? 'text' : 'password'}
                        value={secret}
                        endAction={
                          secret ? (
                            <IconButton variant="ghost" withTooltip={false} label={reveal ? t('settings.hideSecret', 'Hide the secret') : t('settings.showSecret', 'Show the secret')} onClick={() => setReveal(!reveal)}>
                              {reveal ? <EyeStriked /> : <Eye />}
                            </IconButton>
                          ) : undefined
                        }
                      />
                    </Box>
                    {secret && (
                      <IconButton
                        size="L"
                        label={t('settings.copySecret', 'Copy the secret')}
                        onClick={async () => {
                          const done = await copy(secret);
                          toggleNotification(done ? { type: 'success', message: t('share.copied', 'Copied') } : { type: 'warning', message: t('share.copyFailed', 'Copy failed: select the text and copy it') });
                        }}
                      >
                        <Duplicate />
                      </IconButton>
                    )}
                    <Button variant="secondary" size="L" startIcon={<ArrowClockwise />} onClick={() => (secret ? setRotating(true) : rotate())}>
                      {secret ? t('settings.rotate', 'New secret') : t('settings.generate', 'Generate')}
                    </Button>
                  </Flex>
                  <Field.Hint />
                </Field.Root>
              </Grid.Item>
            </Grid.Root>
          </Modal.Body>
          <Modal.Footer>
            <Modal.Close>
              <Button variant="tertiary">{t('common.cancel', 'Cancel')}</Button>
            </Modal.Close>
            <Button type="submit">{t('common.apply', 'Apply')}</Button>
          </Modal.Footer>
        </form>
      </Modal.Content>
      <Dialog.Root open={rotating} onOpenChange={setRotating}>
        <ConfirmDialog
          title={t('settings.rotateTitle', 'Replace the secret?')}
          onConfirm={() => {
            rotate();
            setRotating(false);
          }}
        >
          {t('settings.rotateConfirm', 'Replace the secret? The receiving side must use the new one once you save.')}
        </ConfirmDialog>
      </Dialog.Root>
    </Modal.Root>
  );
}

const DELIVERY_VARIANT = { delivered: 'success', failed: 'danger', pending: 'warning' } as const;

/** The delivery log, loaded when opened. */
export function Deliveries({ formId }: { formId: number }) {
  const { t } = useT();
  const { toggleNotification } = useNotification();
  const [open, setOpen] = React.useState(false);
  const [page, setPage] = React.useState(1);
  const { data: list, isFetching, refetch } = useFormsPluginDeliveriesQuery({ formId, page }, { skip: !open });
  const [retryDelivery] = useFormsPluginRetryDeliveryMutation();

  const retry = async (id: number) => {
    try {
      await retryDelivery({ formId, id }).unwrap();
      toggleNotification({ type: 'success', message: t('deliveries.retried', 'Sent again') });
    } catch (failure) {
      toggleNotification({ type: 'danger', message: apiErrorLines(failure).join(' · ') });
    }
  };

  if (!open) {
    return (
      <Box>
        <Button variant="tertiary" size="S" onClick={() => setOpen(true)} data-testid="show-deliveries">
          {t('deliveries.show', 'Show the delivery log')}
        </Button>
      </Box>
    );
  }
  const pageCount = list?.meta.pagination.pageCount ?? 0;
  return (
    <Flex direction="column" alignItems="stretch" gap={3} data-testid="deliveries">
      <Flex justifyContent="space-between">
        <Typography variant="sigma" textColor="neutral600" tag="h3">{t('deliveries.title', 'Delivery log ({n})', { n: list?.meta.pagination.total ?? 0 })}</Typography>
        <Button variant="tertiary" size="S" startIcon={<ArrowClockwise />} loading={isFetching} onClick={() => void refetch()}>
          {t('deliveries.refresh', 'Refresh')}
        </Button>
      </Flex>
      {!list ? (
        <Typography textColor="neutral600">{t('common.loading', 'Loading…')}</Typography>
      ) : list.data.length === 0 ? (
        <Typography textColor="neutral600">{t('deliveries.empty', 'Nothing sent yet.')}</Typography>
      ) : (
        <Table colCount={6} rowCount={list.data.length + 1}>
          <Thead>
            <Tr>
              <Th><Typography variant="sigma" textColor="neutral600">{t('deliveries.when', 'Created')}</Typography></Th>
              <Th><Typography variant="sigma" textColor="neutral600">{t('deliveries.url', 'URL')}</Typography></Th>
              <Th><Typography variant="sigma" textColor="neutral600">{t('deliveries.status', 'Status')}</Typography></Th>
              <Th><Typography variant="sigma" textColor="neutral600">{t('deliveries.attempts', 'Attempts')}</Typography></Th>
              <Th><Typography variant="sigma" textColor="neutral600">{t('deliveries.last', 'Last answer')}</Typography></Th>
              <Th><VisuallyHidden>{t('deliveries.actions', 'Actions')}</VisuallyHidden></Th>
            </Tr>
          </Thead>
          <Tbody>
            {list.data.map((row) => (
              <Tr key={row.id}>
                <Td><Typography textColor="neutral800">{formatDate(row.createdAt)}</Typography></Td>
                <Td><Typography textColor="neutral800" ellipsis maxWidth="24rem">{row.url}</Typography></Td>
                <Td><Badge variant={DELIVERY_VARIANT[row.deliveryStatus]}>{t(`deliveries.${row.deliveryStatus}`, row.deliveryStatus)}</Badge></Td>
                <Td><Typography textColor="neutral800">{row.attempts}</Typography></Td>
                <Td>
                  <Typography variant="pi" textColor="neutral800">
                    {row.lastStatus ?? '—'}
                    {row.lastError ? ` · ${row.lastError}` : ''}
                    {row.deliveryStatus === 'pending' && row.nextAt ? ` · ${t('deliveries.next', 'next {at}', { at: formatDate(row.nextAt) })}` : ''}
                  </Typography>
                </Td>
                <Td>
                  {row.deliveryStatus !== 'delivered' && (
                    <Flex justifyContent="flex-end">
                      <Button variant="tertiary" size="S" onClick={() => void retry(row.id)}>{t('deliveries.retry', 'Retry now')}</Button>
                    </Flex>
                  )}
                </Td>
              </Tr>
            ))}
          </Tbody>
        </Table>
      )}
      {pageCount > 1 && (
        <Flex gap={2} justifyContent="flex-end">
          <Button variant="tertiary" size="S" disabled={page <= 1} onClick={() => setPage(page - 1)}>{t('common.previous', 'Previous')}</Button>
          <Typography variant="pi" textColor="neutral600">{page} / {pageCount}</Typography>
          <Button variant="tertiary" size="S" disabled={page >= pageCount} onClick={() => setPage(page + 1)}>{t('common.next', 'Next')}</Button>
        </Flex>
      )}
    </Flex>
  );
}
