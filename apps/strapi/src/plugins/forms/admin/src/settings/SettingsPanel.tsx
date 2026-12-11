/**
 * A form's settings (PUT /forms/forms/:id without the definition): name and
 * slug, titles, access (public / signed-in / unlisted + a new secret link),
 * opening dates and capacity, the closed message, what happens after
 * submitting, staff notifications with conditional routing, the
 * submitter's confirmation per locale, webhooks (secret shown on demand,
 * rotated; delivery log with retry), duplicate control, the admin roles
 * that may see the form, and how long its submissions are kept.
 *
 * Edited as a local copy, saved with one button (translated texts per
 * locale with the panel's own language switcher).
 */
import * as React from 'react';

import { Alert, Badge, Box, Button, Checkbox, Dialog, Field, Flex, IconButton, SingleSelect, SingleSelectOption, Table, Tbody, Td, TextInput, Th, Thead, Tr, Typography } from '@strapi/design-system';
import { Eye, EyeStriked, Plus, Trash, ArrowClockwise } from '@strapi/icons';
import { useFetchClient, useNotification } from '@strapi/strapi/admin';

import { choiceOptions, listFields, setTranslation, translate, type Condition, type FormDefinition } from '@cms/forms';

import { API, errorLines, formatDate, randomSecret, SETTING_KEYS, type Delivery, type FormAdmin, type Settings, type SiteConfig, type StaffRoute, type Webhook } from '../api';
import { ConditionEditor } from '../components/ConditionEditor';
import { NumberRow, SelectRow, TextRow, ToggleRow, TranslatableRow } from '../components/inputs';
import { useT } from '../utils/i18n';

/** ISO date ↔ the value of an `<input type="datetime-local">` (the admin's time zone). */
export function toLocalInput(iso: string | null | undefined): string {
  if (!iso) return '';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}
export function fromLocalInput(value: string): string | null {
  if (!value) return null;
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : date.toISOString();
}

const pickSettings = (form: FormAdmin): Settings => Object.fromEntries(SETTING_KEYS.map((key) => [key, structuredClone(form[key] ?? null)])) as Settings;

function Section({ title, description, children, testId }: { title: string; description?: string; children: React.ReactNode; testId?: string }) {
  return (
    <Box background="neutral0" padding={5} hasRadius shadow="tableShadow" data-testid={testId}>
      <Typography variant="delta" tag="h2">{title}</Typography>
      {description && (
        <Box paddingTop={1}>
          <Typography variant="pi" textColor="neutral600">{description}</Typography>
        </Box>
      )}
      <Flex direction="column" alignItems="stretch" gap={4} paddingTop={4}>
        {children}
      </Flex>
    </Box>
  );
}

interface Props {
  form: FormAdmin;
  definition: FormDefinition;
  config: SiteConfig | null;
  canManage: boolean;
  onSaved: (form: FormAdmin) => void;
  onDeleted: () => void;
  onDuplicated: (id: number) => void;
  onDelete: () => Promise<unknown>;
}

export function SettingsPanel({ form, definition, config, canManage, onSaved, onDeleted, onDuplicated, onDelete }: Props) {
  const { t } = useT();
  const { get, put, post } = useFetchClient();
  const { toggleNotification } = useNotification();
  const [value, setValue] = React.useState<Settings>(() => pickSettings(form));
  const [saved, setSaved] = React.useState(() => JSON.stringify(pickSettings(form)));
  const [locale, setLocale] = React.useState(definition.defaultLocale);
  const [busy, setBusy] = React.useState(false);
  const [errors, setErrors] = React.useState<Record<string, string>>({});
  const [roles, setRoles] = React.useState<Array<{ id: number; name: string; superAdmin: boolean }> | null>(null);
  const [confirmDelete, setConfirmDelete] = React.useState(false);
  const disabled = !canManage;
  const dl = definition.defaultLocale;
  const dirty = JSON.stringify(value) !== saved;

  React.useEffect(() => {
    if (!canManage) return;
    get<{ data: Array<{ id: number; name: string; superAdmin: boolean }> }>(`${API}/roles`)
      .then(({ data }) => setRoles(data.data))
      .catch(() => setRoles([]));
  }, [get, canManage]);

  const set = <K extends keyof Settings>(key: K, next: Settings[K]) => setValue((current) => ({ ...current, [key]: next }));
  const setText = (key: 'title' | 'description' | 'closedMessage', text: string) => set(key, setTranslation(value[key] ?? undefined, locale, text, dl) ?? null);

  const emailFields = listFields(definition).filter((field) => !field.parent && field.type === 'email');
  const fieldOptions = [{ value: '', label: t('settings.none', '—') }, ...emailFields.map((field) => ({ value: field.path, label: translate(field.schema.title, locale, dl) || field.name }))];
  // Staff routes: a select or radio whose options are addresses, or an email field (trusted explicitly below).
  const isAddress = (value: string) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value);
  const addressChoiceFields = listFields(definition).filter((field) => {
    if (field.parent || !['select', 'radio'].includes(field.type)) return false;
    const options = choiceOptions(field.schema);
    return options.length > 0 && options.every((option) => isAddress(option.value));
  });
  const staffFieldOptions = [
    ...fieldOptions,
    ...addressChoiceFields.map((field) => ({ value: field.path, label: translate(field.schema.title, locale, dl) || field.name })),
  ];
  const isEmailField = (path: string | undefined) => emailFields.some((field) => field.path === path);

  const save = async () => {
    setBusy(true);
    setErrors({});
    try {
      const { data } = await put<{ data: FormAdmin }>(`${API}/forms/${form.id}`, value);
      const next = pickSettings(data.data);
      setValue(next);
      setSaved(JSON.stringify(next));
      onSaved(data.data);
      toggleNotification({ type: 'success', message: t('settings.saved', 'Settings saved') });
    } catch (failure) {
      const details = (failure as { response?: { data?: { error?: { details?: { errors?: Array<{ path: string[]; message: string }> } } } } })?.response?.data?.error?.details;
      setErrors(Object.fromEntries((details?.errors ?? []).map((item) => [item.path.join('.'), item.message])));
      toggleNotification({ type: 'danger', message: errorLines(failure).join(' · ') });
    } finally {
      setBusy(false);
    }
  };

  /** One-off actions that save at once: close / reopen, new unlisted link. */
  const act = async (body: Record<string, unknown>, message: string) => {
    try {
      const { data } = await put<{ data: FormAdmin }>(`${API}/forms/${form.id}`, body);
      onSaved(data.data);
      toggleNotification({ type: 'success', message });
    } catch (failure) {
      toggleNotification({ type: 'danger', message: errorLines(failure).join(' · ') });
    }
  };

  const duplicate = async () => {
    try {
      const { data } = await post<{ data: FormAdmin }>(`${API}/forms/${form.id}/duplicate`);
      toggleNotification({ type: 'success', message: t('settings.duplicated', 'Copy created: {name}', { name: data.data.name }) });
      onDuplicated(data.data.id);
    } catch (failure) {
      toggleNotification({ type: 'danger', message: errorLines(failure).join(' · ') });
    }
  };

  const success = value.success ?? { type: 'message' as const };
  const notifications = value.notifications ?? {};
  const staff = notifications.staff ?? [];
  const confirmation = notifications.confirmation ?? {};
  const setStaff = (next: StaffRoute[]) => set('notifications', { ...notifications, staff: next });
  const setConfirmation = (patch: Partial<NonNullable<typeof confirmation>>) => set('notifications', { ...notifications, confirmation: { ...confirmation, ...patch } });
  const webhooks = value.webhooks ?? [];
  const setWebhook = (index: number, patch: Partial<Webhook>) => set('webhooks', webhooks.map((hook, at) => (at === index ? { ...hook, ...patch } : hook)));

  return (
    <Flex direction="column" alignItems="stretch" gap={4} data-testid="settings-panel">
      <Flex justifyContent="space-between" wrap="wrap" gap={2}>
        <Flex gap={1} role="group" aria-label={t('settings.language', 'Language of the texts')}>
          {definition.locales.map((code) => (
            <Button key={code} size="S" variant={code === locale ? 'default' : 'tertiary'} aria-pressed={code === locale} onClick={() => setLocale(code)}>
              {code.toUpperCase()}
            </Button>
          ))}
        </Flex>
        {canManage && (
          <Flex gap={2}>
            {dirty && <Typography variant="pi" textColor="warning600">{t('settings.unsaved', 'Unsaved changes')}</Typography>}
            <Button variant="tertiary" disabled={!dirty || busy} onClick={() => setValue(JSON.parse(saved))}>{t('settings.reset', 'Discard')}</Button>
            <Button loading={busy} disabled={!dirty} onClick={() => void save()} data-testid="settings-save">{t('settings.save', 'Save settings')}</Button>
          </Flex>
        )}
      </Flex>

      <Section title={t('settings.general', 'General')}>
        <Flex gap={4} wrap="wrap" alignItems="flex-start">
          <Box flex="1 1 240px"><TextRow name="name" label={t('settings.name', 'Name (admin only)')} disabled={disabled} required value={value.name ?? ''} error={errors.name} onChange={(next) => set('name', next)} /></Box>
          <Box flex="1 1 240px">
            <TextRow name="slug" label={t('settings.slug', 'Slug (in the URL)')} hint={t('settings.slugHint', 'Changing it breaks links already shared.')} disabled={disabled} required value={value.slug ?? ''} error={errors.slug} onChange={(next) => set('slug', next.toLowerCase())} />
          </Box>
        </Flex>
        <TranslatableRow name="title" label={t('settings.title', 'Title (page title, heading)')} disabled={disabled} value={value.title} locale={locale} defaultLocale={dl} onChange={(text) => setText('title', text)} />
        <TranslatableRow name="description" label={t('settings.description', 'Introduction (under the title)')} disabled={disabled} value={value.description} locale={locale} defaultLocale={dl} multiline onChange={(text) => setText('description', text)} />
      </Section>

      <Section title={t('settings.access', 'Who can answer')} testId="settings-access">
        <SelectRow
          name="access"
          label={t('settings.accessMode', 'Access')}
          disabled={disabled}
          value={value.access}
          onChange={(next) => set('access', next as Settings['access'])}
          options={[
            { value: 'public', label: t('settings.public', 'Public: anyone, listed in the sitemap') },
            ...(config?.auth === false && value.access !== 'signed-in' ? [] : [{ value: 'signed-in', label: t('settings.signedIn', 'Signed-in visitors only') }]),
            { value: 'unlisted', label: t('settings.unlisted', 'Unlisted: only with the secret link, never indexed') },
          ]}
        />
        {value.access === 'unlisted' && canManage && (
          <Flex gap={2}>
            <Typography variant="pi" textColor="neutral600">{t('settings.tokenHint', 'The secret link is in the Share tab.')}</Typography>
            <Button
              variant="secondary"
              size="S"
              startIcon={<ArrowClockwise />}
              onClick={() => {
                if (window.confirm(t('settings.regenerateConfirm', 'Make a new secret link? The current link stops working.'))) void act({ regenerateToken: true }, t('settings.regenerated', 'New secret link created'));
              }}
            >
              {t('settings.regenerate', 'New secret link')}
            </Button>
          </Flex>
        )}
        <Flex gap={4} wrap="wrap" alignItems="flex-start">
          <Box flex="1 1 200px">
            <TextRow name="opensAt" type="datetime-local" label={t('settings.opensAt', 'Opens at')} hint={t('settings.dateHint', 'Empty: no limit. Your time zone.')} disabled={disabled} value={toLocalInput(value.opensAt)} error={errors.opensAt} onChange={(next) => set('opensAt', fromLocalInput(next))} />
          </Box>
          <Box flex="1 1 200px">
            <TextRow name="closesAt" type="datetime-local" label={t('settings.closesAt', 'Closes at')} disabled={disabled} value={toLocalInput(value.closesAt)} error={errors.closesAt} onChange={(next) => set('closesAt', fromLocalInput(next))} />
          </Box>
          <Box flex="1 1 200px">
            <NumberRow name="maxSubmissions" label={t('settings.max', 'Maximum submissions')} hint={t('settings.maxHint', 'Empty: unlimited. {n} received.', { n: form.submissionCount })} disabled={disabled} value={value.maxSubmissions} error={errors.maxSubmissions} onChange={(next) => set('maxSubmissions', next && next > 0 ? Math.round(next) : null)} />
          </Box>
        </Flex>
        <TranslatableRow name="closedMessage" label={t('settings.closedMessage', 'Message when closed or full')} disabled={disabled} value={value.closedMessage} locale={locale} defaultLocale={dl} multiline onChange={(text) => setText('closedMessage', text)} />
        {canManage && form.formStatus !== 'draft' && (
          <Flex gap={2}>
            <Badge variant={form.formStatus === 'closed' ? 'secondary' : 'success'}>{t(`status.${form.formStatus}`, form.formStatus)}</Badge>
            {form.formStatus === 'published' ? (
              <Button variant="danger-light" size="S" onClick={() => void act({ formStatus: 'closed' }, t('settings.closedNow', 'The form is closed'))}>{t('settings.close', 'Close the form now')}</Button>
            ) : (
              <Button variant="secondary" size="S" onClick={() => void act({ formStatus: 'published' }, t('settings.reopened', 'The form is open again'))}>{t('settings.reopen', 'Reopen')}</Button>
            )}
          </Flex>
        )}
      </Section>

      <Section title={t('settings.after', 'After submitting')}>
        <SelectRow
          name="successType"
          label={t('settings.successType', 'Then')}
          disabled={disabled}
          value={success.type}
          onChange={(type) => set('success', { ...success, type: type as 'message' | 'redirect' | 'another' })}
          options={[
            { value: 'message', label: t('settings.successMessage', 'Show a message') },
            { value: 'another', label: t('settings.successAnother', 'Show a message and a “submit another” button') },
            { value: 'redirect', label: t('settings.successRedirect', 'Go to a page') },
          ]}
        />
        {success.type !== 'redirect' && (
          <TranslatableRow
            name="successMessageText"
            label={t('settings.message', 'Message')}
            hint={t('settings.pipingHint', 'Use {{field}} to insert an answer, e.g. Thanks {{name.first}}!')}
            disabled={disabled}
            value={success.message}
            locale={locale}
            defaultLocale={dl}
            multiline
            onChange={(text) => set('success', { ...success, message: setTranslation(success.message, locale, text, dl) })}
          />
        )}
        {success.type === 'another' && (
          <TranslatableRow name="anotherLabel" label={t('settings.anotherLabel', 'Button label')} disabled={disabled} value={success.anotherLabel} locale={locale} defaultLocale={dl} onChange={(text) => set('success', { ...success, anotherLabel: setTranslation(success.anotherLabel, locale, text, dl) })} />
        )}
        {success.type === 'redirect' && (
          <TextRow name="successUrl" label={t('settings.url', 'Page')} hint={t('settings.urlHint', 'A path on the site (/thank-you) or a full https:// URL.')} disabled={disabled} value={success.url ?? ''} error={errors['success.url']} onChange={(url) => set('success', { ...success, url })} />
        )}
      </Section>

      <Section title={t('settings.staff', 'Staff notifications')} description={t('settings.staffHint', 'Each rule emails the answers and a link to the submission. A rule with a condition only sends when it holds (e.g. “department is sales”). Spam is never notified.')} testId="settings-staff">
        {staff.map((route, index) => (
          <Box key={index} padding={3} background="neutral100" hasRadius>
            <Flex direction="column" alignItems="stretch" gap={3}>
              <Flex gap={2} alignItems="flex-end">
                <Box flex="1">
                  <TextRow
                    name={`staff-to-${index}`}
                    label={t('settings.staffTo', 'Send to (emails, comma-separated)')}
                    disabled={disabled}
                    value={(route.to ?? []).join(', ')}
                    error={errors[`notifications.staff.${index}.to`] ?? Object.entries(errors).find(([key]) => key.startsWith(`notifications.staff.${index}.to.`))?.[1]}
                    onChange={(text) => setStaff(staff.map((item, at) => (at === index ? { ...item, to: text.split(/[,;\s]+/).filter(Boolean) } : item)))}
                  />
                </Box>
                <Box flex="1">
                  <SelectRow
                    name={`staff-field-${index}`}
                    label={t('settings.staffField', 'And to the address in a field')}
                    hint={t('settings.staffFieldHint', 'A choice whose options are addresses, or an email field you trust below.')}
                    disabled={disabled}
                    value={route.toField ?? ''}
                    options={staffFieldOptions}
                    onChange={(toField) => setStaff(staff.map((item, at) => (at === index ? { ...item, toField: toField || undefined, toFieldTrusted: undefined } : item)))}
                  />
                </Box>
                {!disabled && (
                  <IconButton label={t('settings.removeRule', 'Remove this rule')} variant="ghost" onClick={() => setStaff(staff.filter((_item, at) => at !== index))}>
                    <Trash />
                  </IconButton>
                )}
              </Flex>
              {isEmailField(route.toField) && (
                <ToggleRow
                  name={`staff-trusted-${index}`}
                  label={t('settings.staffTrusted', 'Send to the address the visitor types')}
                  hint={t('settings.staffTrustedHint', 'The visitor then chooses who receives the answers: anyone could use the form to email anyone. Off, this rule sends nothing to the field.')}
                  disabled={disabled}
                  checked={Boolean(route.toFieldTrusted)}
                  onChange={(toFieldTrusted) => setStaff(staff.map((item, at) => (at === index ? { ...item, toFieldTrusted: toFieldTrusted || undefined } : item)))}
                />
              )}
              <ConditionEditor
                definition={definition}
                locale={locale}
                disabled={disabled}
                label={t('settings.staffWhen', 'Only when (optional)')}
                value={route.when as Condition | undefined}
                onChange={(when) => setStaff(staff.map((item, at) => (at === index ? { ...item, when: when as StaffRoute['when'] } : item)))}
              />
            </Flex>
          </Box>
        ))}
        {!disabled && (
          <Box>
            <Button variant="secondary" size="S" startIcon={<Plus />} onClick={() => setStaff([...staff, { to: [] }])} disabled={staff.length >= 20}>
              {t('settings.addRule', 'Add a notification rule')}
            </Button>
          </Box>
        )}
      </Section>

      <Section title={t('settings.confirmation', 'Confirmation to the submitter')} description={t('settings.confirmationHint', 'Sent in the language the form was filled in. {{field}} inserts an answer.')}>
        <ToggleRow name="confirmEnabled" label={t('settings.confirmEnabled', 'Send a confirmation email')} disabled={disabled} checked={Boolean(confirmation.enabled)} onChange={(enabled) => setConfirmation({ enabled })} />
        {confirmation.enabled && (
          <>
            <SelectRow name="confirmField" label={t('settings.confirmField', 'Email field')} hint={emailFields.length ? undefined : t('settings.noEmailField', 'Add an Email field to the form first.')} disabled={disabled} value={confirmation.emailField ?? ''} options={fieldOptions} onChange={(emailField) => setConfirmation({ emailField: emailField || undefined })} />
            <TranslatableRow name="confirmSubject" label={t('settings.subject', 'Subject')} disabled={disabled} value={confirmation.subject} locale={locale} defaultLocale={dl} onChange={(text) => setConfirmation({ subject: setTranslation(confirmation.subject, locale, text, dl) })} />
            <TranslatableRow name="confirmBody" label={t('settings.body', 'Message')} disabled={disabled} value={confirmation.body} locale={locale} defaultLocale={dl} multiline onChange={(text) => setConfirmation({ body: setTranslation(confirmation.body, locale, text, dl) })} />
            <ToggleRow name="confirmAnswers" label={t('settings.includeAnswers', 'Include a copy of the answers')} disabled={disabled} checked={Boolean(confirmation.includeAnswers)} onChange={(includeAnswers) => setConfirmation({ includeAnswers })} />
          </>
        )}
      </Section>

      <Section title={t('settings.webhooks', 'Webhooks')} description={t('settings.webhooksHint', 'Each accepted submission is POSTed as JSON, signed with the secret (x-cms-signature, see SPEC.md §14), retried for about 4 hours.')} testId="settings-webhooks">
        {webhooks.map((hook, index) => (
          <WebhookRow
            key={hook.id ?? `new-${index}`}
            hook={hook}
            index={index}
            disabled={disabled}
            error={errors[`webhooks.${index}.url`]}
            onChange={(patch) => setWebhook(index, patch)}
            onRemove={() => set('webhooks', webhooks.filter((_item, at) => at !== index))}
          />
        ))}
        {!disabled && (
          <Box>
            <Button variant="secondary" size="S" startIcon={<Plus />} disabled={webhooks.length >= 10} onClick={() => set('webhooks', [...webhooks, { url: '', enabled: true }])}>
              {t('settings.addWebhook', 'Add a webhook')}
            </Button>
          </Box>
        )}
        {canManage && form.webhooks && form.webhooks.length > 0 && <Deliveries formId={form.id} />}
      </Section>

      <Section title={t('settings.rules', 'Duplicates, access and retention')}>
        <Flex gap={4} wrap="wrap" alignItems="flex-start">
          <Box flex="1 1 240px">
            <SelectRow
              name="duplicates"
              label={t('settings.duplicates', 'One answer per')}
              disabled={disabled}
              value={value.duplicates ?? 'none'}
              onChange={(next) => set('duplicates', next as Settings['duplicates'])}
              options={[
                { value: 'none', label: t('settings.dupNone', 'No limit') },
                { value: 'user', label: t('settings.dupUser', 'Signed-in visitor') },
                { value: 'email', label: t('settings.dupEmail', 'Email address') },
              ]}
            />
          </Box>
          {value.duplicates === 'email' && (
            <Box flex="1 1 240px">
              <SelectRow name="duplicateField" label={t('settings.dupField', 'Email field checked')} disabled={disabled} value={value.duplicateField ?? ''} options={fieldOptions} onChange={(next) => set('duplicateField', next || null)} />
            </Box>
          )}
          <Box flex="1 1 240px">
            <NumberRow
              name="retentionDays"
              label={t('settings.retention', 'Delete submissions after (days)')}
              hint={t('settings.retentionHint', 'Empty: the server default (FORMS_RETENTION_DAYS). 0: keep forever.')}
              disabled={disabled}
              value={value.retentionDays}
              onChange={(next) => set('retentionDays', next === undefined || next === null || Number.isNaN(next) ? null : Math.max(0, Math.round(next)))}
            />
          </Box>
        </Flex>
        <Box>
          <Typography variant="pi" fontWeight="bold" tag="p">{t('settings.roles', 'Admin roles that see this form and its submissions')}</Typography>
          <Typography variant="pi" textColor="neutral600" tag="p">{t('settings.rolesHint', 'None checked: every role with the Forms permissions. Super admins always see it.')}</Typography>
          <Flex gap={4} wrap="wrap" paddingTop={2} role="group" aria-label={t('settings.roles', 'Admin roles that see this form and its submissions')}>
            {(roles ?? []).filter((role) => !role.superAdmin).map((role) => {
              const checked = (value.allowedRoles ?? []).includes(role.id);
              return (
                <Checkbox
                  key={role.id}
                  disabled={disabled}
                  checked={checked}
                  onCheckedChange={(next: boolean) => {
                    const list = new Set(value.allowedRoles ?? []);
                    if (next) list.add(role.id);
                    else list.delete(role.id);
                    set('allowedRoles', list.size ? [...list] : null);
                  }}
                >
                  {role.name}
                </Checkbox>
              );
            })}
            {roles === null && canManage && <Typography variant="pi">{t('common.loading', 'Loading…')}</Typography>}
          </Flex>
        </Box>
      </Section>

      {canManage && (
        <Section title={t('settings.danger', 'Copy or delete')}>
          <Flex gap={2}>
            <Button variant="secondary" onClick={() => void duplicate()}>{t('settings.duplicate', 'Duplicate the form')}</Button>
            <Button variant="danger-light" startIcon={<Trash />} onClick={() => setConfirmDelete(true)}>{t('settings.delete', 'Delete the form')}</Button>
          </Flex>
        </Section>
      )}

      <Dialog.Root open={confirmDelete} onOpenChange={setConfirmDelete}>
        <Dialog.Content>
          <Dialog.Header>{t('settings.deleteTitle', 'Delete “{name}”?', { name: form.name })}</Dialog.Header>
          <Dialog.Body>
            <Typography>{t('settings.deleteBody', 'The form, its versions, its {n} submission(s) and their files are deleted for good.', { n: form.submissionCount })}</Typography>
          </Dialog.Body>
          <Dialog.Footer>
            <Dialog.Cancel>
              <Button variant="tertiary">{t('common.cancel', 'Cancel')}</Button>
            </Dialog.Cancel>
            <Dialog.Action>
              <Button
                variant="danger"
                onClick={async () => {
                  try {
                    await onDelete();
                    onDeleted();
                  } catch (failure) {
                    toggleNotification({ type: 'danger', message: errorLines(failure).join(' · ') });
                  }
                }}
              >
                {t('settings.deleteConfirm', 'Delete')}
              </Button>
            </Dialog.Action>
          </Dialog.Footer>
        </Dialog.Content>
      </Dialog.Root>
    </Flex>
  );
}

function WebhookRow({ hook, index, disabled, error, onChange, onRemove }: { hook: Webhook; index: number; disabled: boolean; error?: string; onChange: (patch: Partial<Webhook>) => void; onRemove: () => void }) {
  const { t } = useT();
  const [reveal, setReveal] = React.useState(false);
  const secret = hook.secret ?? '';
  return (
    <Box padding={3} background="neutral100" hasRadius data-testid={`webhook-${index}`}>
      <Flex direction="column" alignItems="stretch" gap={2}>
        <Flex gap={2} alignItems="flex-end">
          <Box flex="1">
            <TextRow name={`webhook-url-${index}`} label={t('settings.webhookUrl', 'URL (https)')} disabled={disabled} value={hook.url} error={error} placeholder="https://example.com/hooks/forms" onChange={(url) => onChange({ url })} />
          </Box>
          <Checkbox disabled={disabled} checked={hook.enabled !== false} onCheckedChange={(enabled: boolean) => onChange({ enabled })}>
            {t('settings.webhookEnabled', 'Enabled')}
          </Checkbox>
          {!disabled && (
            <IconButton label={t('settings.removeWebhook', 'Remove this webhook')} variant="ghost" onClick={onRemove}>
              <Trash />
            </IconButton>
          )}
        </Flex>
        <Flex gap={2} alignItems="flex-end">
          <Box flex="1">
            <Field.Root name={`webhook-secret-${index}`} hint={secret ? undefined : t('settings.secretNew', 'A secret is generated when you save.')}>
              <Field.Label>{t('settings.secret', 'Signing secret')}</Field.Label>
              <TextInput readOnly type={reveal ? 'text' : 'password'} value={secret} />
              <Field.Hint />
            </Field.Root>
          </Box>
          {secret && (
            <IconButton label={reveal ? t('settings.hideSecret', 'Hide the secret') : t('settings.showSecret', 'Show the secret')} variant="ghost" onClick={() => setReveal(!reveal)}>
              {reveal ? <EyeStriked /> : <Eye />}
            </IconButton>
          )}
          {!disabled && (
            <Button
              variant="tertiary"
              size="S"
              onClick={() => {
                if (!secret || window.confirm(t('settings.rotateConfirm', 'Replace the secret? The receiving side must use the new one once you save.'))) {
                  onChange({ secret: randomSecret() });
                  setReveal(true);
                }
              }}
            >
              {t('settings.rotate', 'New secret')}
            </Button>
          )}
        </Flex>
      </Flex>
    </Box>
  );
}

const DELIVERY_VARIANT = { delivered: 'success', failed: 'danger', pending: 'warning' } as const;

function Deliveries({ formId }: { formId: number }) {
  const { t } = useT();
  const { get, post } = useFetchClient();
  const { toggleNotification } = useNotification();
  const [page, setPage] = React.useState(1);
  const [list, setList] = React.useState<{ data: Delivery[]; meta: { pagination: { pageCount: number; total: number } } } | null>(null);
  const [reload, setReload] = React.useState(0);
  const [open, setOpen] = React.useState(false);

  React.useEffect(() => {
    if (!open) return;
    get<{ data: Delivery[]; meta: { pagination: { pageCount: number; total: number } } }>(`${API}/forms/${formId}/deliveries?page=${page}`)
      .then(({ data }) => setList(data))
      .catch(() => setList({ data: [], meta: { pagination: { pageCount: 0, total: 0 } } }));
  }, [get, formId, page, reload, open]);

  const retry = async (id: number) => {
    try {
      await post(`${API}/forms/${formId}/deliveries/${id}/retry`);
      toggleNotification({ type: 'success', message: t('deliveries.retried', 'Sent again') });
    } catch (failure) {
      toggleNotification({ type: 'danger', message: errorLines(failure).join(' · ') });
    }
    setReload((n) => n + 1);
  };

  if (!open) {
    return (
      <Box>
        <Button variant="tertiary" size="S" onClick={() => setOpen(true)} data-testid="show-deliveries">{t('deliveries.show', 'Show the delivery log')}</Button>
      </Box>
    );
  }
  return (
    <Box data-testid="deliveries">
      <Flex justifyContent="space-between" paddingBottom={2}>
        <Typography variant="sigma">{t('deliveries.title', 'Delivery log ({n})', { n: list?.meta.pagination.total ?? 0 })}</Typography>
        <Button variant="tertiary" size="S" startIcon={<ArrowClockwise />} onClick={() => setReload((n) => n + 1)}>{t('deliveries.refresh', 'Refresh')}</Button>
      </Flex>
      {!list ? (
        <Typography>{t('common.loading', 'Loading…')}</Typography>
      ) : list.data.length === 0 ? (
        <Typography textColor="neutral600">{t('deliveries.empty', 'Nothing sent yet.')}</Typography>
      ) : (
        <Table colCount={6} rowCount={list.data.length + 1}>
          <Thead>
            <Tr>
              <Th><Typography variant="sigma">{t('deliveries.when', 'Created')}</Typography></Th>
              <Th><Typography variant="sigma">{t('deliveries.url', 'URL')}</Typography></Th>
              <Th><Typography variant="sigma">{t('deliveries.status', 'Status')}</Typography></Th>
              <Th><Typography variant="sigma">{t('deliveries.attempts', 'Attempts')}</Typography></Th>
              <Th><Typography variant="sigma">{t('deliveries.last', 'Last answer')}</Typography></Th>
              <Th><Typography variant="sigma">{t('deliveries.actions', 'Actions')}</Typography></Th>
            </Tr>
          </Thead>
          <Tbody>
            {list.data.map((row) => (
              <Tr key={row.id}>
                <Td><Typography variant="pi">{formatDate(row.createdAt)}</Typography></Td>
                <Td><Typography variant="pi" ellipsis style={{ maxWidth: 240, display: 'block' }}>{row.url}</Typography></Td>
                <Td><Badge variant={DELIVERY_VARIANT[row.deliveryStatus]}>{t(`deliveries.${row.deliveryStatus}`, row.deliveryStatus)}</Badge></Td>
                <Td><Typography variant="pi">{row.attempts}</Typography></Td>
                <Td>
                  <Typography variant="pi">
                    {row.lastStatus ?? '—'}
                    {row.lastError ? ` · ${row.lastError}` : ''}
                    {row.deliveryStatus === 'pending' && row.nextAt ? ` · ${t('deliveries.next', 'next {at}', { at: formatDate(row.nextAt) })}` : ''}
                  </Typography>
                </Td>
                <Td>
                  {row.deliveryStatus !== 'delivered' && (
                    <Button variant="tertiary" size="S" onClick={() => void retry(row.id)}>{t('deliveries.retry', 'Retry now')}</Button>
                  )}
                </Td>
              </Tr>
            ))}
          </Tbody>
        </Table>
      )}
      {list && list.meta.pagination.pageCount > 1 && (
        <Flex gap={2} paddingTop={2}>
          <Button variant="tertiary" size="S" disabled={page <= 1} onClick={() => setPage(page - 1)}>{t('common.previous', 'Previous')}</Button>
          <Typography variant="pi">{page} / {list.meta.pagination.pageCount}</Typography>
          <Button variant="tertiary" size="S" disabled={page >= list.meta.pagination.pageCount} onClick={() => setPage(page + 1)}>{t('common.next', 'Next')}</Button>
        </Flex>
      )}
    </Box>
  );
}

