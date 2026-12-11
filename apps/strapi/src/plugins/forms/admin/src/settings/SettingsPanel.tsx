/**
 * A form's settings (PUT /forms/forms/:id without the definition), in
 * sections like Strapi's Settings pages: general (name, slug, title,
 * introduction), access (public / signed-in / unlisted + a new secret
 * link), availability (opening dates, capacity, closed message, close or
 * reopen now), after submitting, staff notifications with conditional
 * routing, the submitter's confirmation email, webhooks (secret shown on
 * demand, rotated; delivery log with retry), spam and duplicates, the admin
 * roles that may see the form, how long its submissions are kept, and
 * duplicate / delete.
 *
 * Where submissions go is guarded like on the server: staff are picked
 * among the admin users who may read this form (never typed), routing by
 * answer only follows a select or radio whose options map to them,
 * confirmations need Turnstile, and notifications and webhooks are only
 * editable (and webhook URLs only visible) with "Read submissions".
 *
 * Edited as a local copy and saved with the bar's Save button, which stays
 * in view; leaving with unsaved changes asks first. Translated texts are
 * edited one locale at a time (the bar's language picker).
 */
import * as React from 'react';

import { Alert, Box, Button, Dialog, Field, Flex, Grid, IconButton, MultiSelect, MultiSelectOption, SingleSelect, SingleSelectOption, Status, Typography } from '@strapi/design-system';
import { ArrowClockwise, Check, Duplicate, Plus, Trash } from '@strapi/icons';
import { ConfirmDialog, useFetchClient, useNotification } from '@strapi/strapi/admin';

import { choiceOptions, listFields, setTranslation, translate, type Condition, type FormDefinition } from '@cms/forms';

import { API, DESTINATION_KEYS, SETTING_KEYS, type FormAdmin, type Settings, type SiteConfig, type StaffRoute } from '../api';
import { ConditionEditor } from '../components/ConditionEditor';
import { NumberRow, SelectRow, TextRow, ToggleRow, TranslatableRow } from '../components/inputs';
import { apiErrorLines, fieldErrors, useFormsPluginReadersQuery, useFormsPluginRolesQuery } from '../lib/formsApi';
import { useT } from '../utils/i18n';
import { DateTimeRow, Section, StaffPicker, UnsavedChangesGuard } from './parts';
import { Deliveries, WebhookTable } from './Webhooks';

const pickSettings = (form: FormAdmin): Settings => Object.fromEntries(SETTING_KEYS.map((key) => [key, structuredClone(form[key] ?? null)])) as Settings;

/** The unsaved settings kept for this form, if they were made on the settings as saved now. */
function readDraft(key: string, base: string): Settings | null {
  try {
    const draft = JSON.parse(sessionStorage.getItem(key) ?? 'null') as { base?: string; value?: Settings } | null;
    return draft && draft.base === base && draft.value ? draft.value : null;
  } catch {
    return null;
  }
}

const MAX_RULES = 20;
const NO_READERS: never[] = [];
const NO_ROLES: never[] = [];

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

type Confirm = 'regenerate' | 'close' | 'delete' | null;

export function SettingsPanel({ form, definition, config, canManage, onSaved, onDeleted, onDuplicated, onDelete }: Props) {
  const { t } = useT();
  const { put, post } = useFetchClient();
  const { toggleNotification } = useNotification();
  const draftKey = `strapi-forms-settings-draft:${form.id}`;
  const [saved, setSaved] = React.useState(() => JSON.stringify(pickSettings(form)));
  // Unsaved edits survive switching to another tab of the form (the panel unmounts): kept for the session.
  const [value, setValue] = React.useState<Settings>(() => readDraft(draftKey, saved) ?? pickSettings(form));
  const [locale, setLocale] = React.useState(definition.defaultLocale);
  const [busy, setBusy] = React.useState(false);
  const [errors, setErrors] = React.useState<Record<string, string>>({});
  const [confirm, setConfirm] = React.useState<Confirm>(null);
  const disabled = !canManage;
  /** Notifications and webhooks: "Manage forms" and "Read submissions" (the server checks it too). */
  const integrations = canManage && Boolean(config?.integrations);
  const destinationsDisabled = !integrations;
  const dl = definition.defaultLocale;
  const dirty = React.useMemo(() => JSON.stringify(value) !== saved, [value, saved]);
  /** Set when leaving on purpose (deleted, duplicated): no unsaved-changes prompt then. */
  const leaving = React.useRef(false);

  React.useEffect(() => {
    try {
      if (dirty && !leaving.current) sessionStorage.setItem(draftKey, JSON.stringify({ base: saved, value }));
      else sessionStorage.removeItem(draftKey);
    } catch {
      // Storage full or disabled: the draft just isn't kept across tabs.
    }
  }, [dirty, value, saved, draftKey]);
  const dropDraft = () => {
    try {
      sessionStorage.removeItem(draftKey);
    } catch {
      // nothing kept
    }
  };

  const readers = useFormsPluginReadersQuery(form.id, { skip: !integrations }).data ?? NO_READERS;
  const rolesQuery = useFormsPluginRolesQuery(undefined, { skip: !canManage });
  const roles = (rolesQuery.data ?? NO_ROLES).filter((role) => !role.superAdmin);

  const set = <K extends keyof Settings>(key: K, next: Settings[K]) => setValue((current) => ({ ...current, [key]: next }));
  const setText = (key: 'title' | 'description' | 'closedMessage', text: string) => set(key, setTranslation(value[key] ?? undefined, locale, text, dl) ?? null);

  const fields = React.useMemo(() => listFields(definition).filter((field) => !field.parent), [definition]);
  const emailFields = fields.filter((field) => field.type === 'email');
  const fieldOptions = [{ value: '', label: t('settings.none', '—') }, ...emailFields.map((field) => ({ value: field.path, label: translate(field.schema.title, locale, dl) || field.name }))];
  // Routing by answer: a select or radio (the visitor picks an option, never types an address).
  const routingFields = fields.filter((field) => field.type === 'select' || field.type === 'radio');
  const routingOptions = [{ value: '', label: t('settings.none', '—') }, ...routingFields.map((field) => ({ value: field.path, label: translate(field.schema.title, locale, dl) || field.name }))];
  const optionsOf = (path: string | undefined) => {
    const field = routingFields.find((candidate) => candidate.path === path);
    return field ? choiceOptions(field.schema).map((option) => ({ value: option.value, label: translate(option.label as never, locale, dl) || option.value })) : [];
  };
  const errorAt = (prefix: string) => errors[prefix] ?? Object.entries(errors).find(([key]) => key.startsWith(`${prefix}.`))?.[1];

  const save = async () => {
    setBusy(true);
    setErrors({});
    try {
      // Without "Read submissions", notifications and webhooks are not sent (the server would refuse them).
      const body = integrations ? value : Object.fromEntries(Object.entries(value).filter(([key]) => !(DESTINATION_KEYS as readonly string[]).includes(key)));
      const { data } = await put<{ data: FormAdmin }>(`${API}/forms/${form.id}`, body);
      const next = pickSettings(data.data);
      setValue(next);
      setSaved(JSON.stringify(next));
      onSaved(data.data);
      toggleNotification({ type: 'success', message: t('settings.saved', 'Settings saved') });
    } catch (failure) {
      setErrors(fieldErrors(failure));
      toggleNotification({ type: 'danger', message: apiErrorLines(failure).join(' · ') });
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
      toggleNotification({ type: 'danger', message: apiErrorLines(failure).join(' · ') });
    }
  };

  const duplicate = async () => {
    try {
      const { data } = await post<{ data: FormAdmin }>(`${API}/forms/${form.id}/duplicate`);
      toggleNotification({ type: 'success', message: t('settings.duplicated', 'Copy created: {name}', { name: data.data.name }) });
      leaving.current = true;
      dropDraft();
      onDuplicated(data.data.id);
    } catch (failure) {
      toggleNotification({ type: 'danger', message: apiErrorLines(failure).join(' · ') });
    }
  };

  const remove = async () => {
    try {
      await onDelete();
      leaving.current = true;
      dropDraft();
      onDeleted();
    } catch (failure) {
      toggleNotification({ type: 'danger', message: apiErrorLines(failure).join(' · ') });
    }
  };

  const success = value.success ?? { type: 'message' as const };
  const notifications = value.notifications ?? {};
  const staff = notifications.staff ?? [];
  const confirmation = notifications.confirmation ?? {};
  const setStaff = (next: StaffRoute[]) => set('notifications', { ...notifications, staff: next });
  const setRule = (index: number, patch: (route: StaffRoute) => StaffRoute) => setStaff(staff.map((item, at) => (at === index ? patch(item) : item)));
  const setConfirmation = (patch: Partial<NonNullable<typeof confirmation>>) => set('notifications', { ...notifications, confirmation: { ...confirmation, ...patch } });

  const half = { col: 6, s: 12, direction: 'column', alignItems: 'stretch' } as const;
  const full = { col: 12, direction: 'column', alignItems: 'stretch' } as const;

  return (
    <Flex direction="column" alignItems="stretch" gap={4} data-testid="settings-panel">
      <UnsavedChangesGuard when={() => dirty && !leaving.current} onLeave={dropDraft} />

      {/* The save bar stays in view while scrolling, like the edit view's header. */}
      <Box position="sticky" top={0} zIndex="navigation" background="neutral0" hasRadius shadow="filterShadow" paddingTop={3} paddingBottom={3} paddingLeft={7} paddingRight={7}>
        <Flex justifyContent="space-between" alignItems="center" gap={4} wrap="wrap">
          <Flex gap={4} alignItems="center">
            {definition.locales.length > 1 && (
              <Box width="10rem">
                <SingleSelect size="S" aria-label={t('settings.language', 'Language of the texts')} value={locale} onChange={(next: string | number) => setLocale(String(next))}>
                  {definition.locales.map((code) => (
                    <SingleSelectOption key={code} value={code}>
                      {code.toUpperCase()}
                    </SingleSelectOption>
                  ))}
                </SingleSelect>
              </Box>
            )}
            {canManage &&
              (dirty ? (
                <Status variant="warning" size="S">
                  <Typography tag="span" variant="omega" fontWeight="bold">{t('settings.unsaved', 'Unsaved changes')}</Typography>
                </Status>
              ) : (
                <Typography variant="pi" textColor="neutral600">{t('settings.upToDate', 'All settings saved')}</Typography>
              ))}
          </Flex>
          {canManage && (
            <Flex gap={2}>
              <Button variant="tertiary" disabled={!dirty || busy} onClick={() => { setValue(JSON.parse(saved)); setErrors({}); }}>
                {t('settings.reset', 'Discard')}
              </Button>
              <Button startIcon={<Check />} loading={busy} disabled={!dirty} onClick={() => void save()} data-testid="settings-save">
                {t('settings.saveShort', 'Save')}
              </Button>
            </Flex>
          )}
        </Flex>
      </Box>

      <Section title={t('settings.general', 'General')} description={t('settings.generalHint', 'How the form is named in the admin, its address and what visitors read first.')}>
        <Grid.Root gap={4}>
          <Grid.Item {...half}>
            <TextRow name="name" label={t('settings.name', 'Name (admin only)')} disabled={disabled} required value={value.name ?? ''} error={errors.name} onChange={(next) => set('name', next)} />
          </Grid.Item>
          <Grid.Item {...half}>
            <TextRow name="slug" label={t('settings.slug', 'Slug (in the URL)')} hint={t('settings.slugHint', 'Changing it breaks links already shared.')} disabled={disabled} required value={value.slug ?? ''} error={errors.slug} onChange={(next) => set('slug', next.toLowerCase())} />
          </Grid.Item>
          <Grid.Item {...full}>
            <TranslatableRow name="title" label={t('settings.title', 'Title (page title, heading)')} disabled={disabled} value={value.title} locale={locale} defaultLocale={dl} onChange={(text) => setText('title', text)} />
          </Grid.Item>
          <Grid.Item {...full}>
            <TranslatableRow name="description" label={t('settings.description', 'Introduction (under the title)')} disabled={disabled} value={value.description} locale={locale} defaultLocale={dl} multiline onChange={(text) => setText('description', text)} />
          </Grid.Item>
        </Grid.Root>
      </Section>

      <Section title={t('settings.access', 'Who can answer')} description={t('settings.accessHint', 'Public forms are listed in the sitemap; unlisted ones only open with their secret link.')} testId="settings-access">
        <Grid.Root gap={4}>
          <Grid.Item {...half}>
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
          </Grid.Item>
          {value.access === 'unlisted' && canManage && (
            <Grid.Item {...half}>
              <Field.Root name="secret-link" hint={t('settings.tokenHint', 'The secret link is in the Share tab.')}>
                <Field.Label>{t('settings.secretLink', 'Secret link')}</Field.Label>
                <Box>
                  <Button variant="secondary" size="L" startIcon={<ArrowClockwise />} onClick={() => setConfirm('regenerate')}>
                    {t('settings.regenerate', 'New secret link')}
                  </Button>
                </Box>
                <Field.Hint />
              </Field.Root>
            </Grid.Item>
          )}
        </Grid.Root>
      </Section>

      <Section
        title={t('settings.availability', 'Availability')}
        description={t('settings.availabilityHint', 'When the form takes answers, and how many. Dates are in your time zone; empty means no limit.')}
        action={
          canManage && form.formStatus !== 'draft' ? (
            <Flex gap={2}>
              <Status variant={form.formStatus === 'closed' ? 'neutral' : 'success'} size="S">
                <Typography tag="span" variant="omega" fontWeight="bold">{t(`status.${form.formStatus}`, form.formStatus)}</Typography>
              </Status>
              {form.formStatus === 'published' ? (
                <Button variant="danger-light" size="S" onClick={() => setConfirm('close')}>{t('settings.close', 'Close the form now')}</Button>
              ) : (
                <Button variant="secondary" size="S" onClick={() => void act({ formStatus: 'published' }, t('settings.reopened', 'The form is open again'))}>{t('settings.reopen', 'Reopen')}</Button>
              )}
            </Flex>
          ) : undefined
        }
      >
        <Grid.Root gap={4}>
          <Grid.Item {...half}>
            <DateTimeRow name="opensAt" label={t('settings.opensAt', 'Opens at')} disabled={disabled} value={value.opensAt} error={errors.opensAt} onChange={(next) => set('opensAt', next)} />
          </Grid.Item>
          <Grid.Item {...half}>
            <DateTimeRow name="closesAt" label={t('settings.closesAt', 'Closes at')} disabled={disabled} value={value.closesAt} error={errors.closesAt} onChange={(next) => set('closesAt', next)} />
          </Grid.Item>
          <Grid.Item {...half}>
            <NumberRow name="maxSubmissions" label={t('settings.max', 'Maximum submissions')} hint={t('settings.maxHint', 'Empty: unlimited. {n} received.', { n: form.submissionCount })} disabled={disabled} value={value.maxSubmissions} error={errors.maxSubmissions} onChange={(next) => set('maxSubmissions', next && next > 0 ? Math.round(next) : null)} />
          </Grid.Item>
          <Grid.Item {...full}>
            <TranslatableRow name="closedMessage" label={t('settings.closedMessage', 'Message when closed or full')} disabled={disabled} value={value.closedMessage} locale={locale} defaultLocale={dl} multiline onChange={(text) => setText('closedMessage', text)} />
          </Grid.Item>
        </Grid.Root>
      </Section>

      <Section title={t('settings.after', 'After submitting')} description={t('settings.afterHint', 'What the visitor sees once their answers are sent.')}>
        <Grid.Root gap={4}>
          <Grid.Item {...half}>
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
          </Grid.Item>
          {success.type === 'redirect' && (
            <Grid.Item {...half}>
              <TextRow name="successUrl" label={t('settings.url', 'Page')} hint={t('settings.urlHint', 'A path on the site (/thank-you) or a full https:// URL.')} disabled={disabled} value={success.url ?? ''} error={errors['success.url']} onChange={(url) => set('success', { ...success, url })} />
            </Grid.Item>
          )}
          {success.type === 'another' && (
            <Grid.Item {...half}>
              <TranslatableRow name="anotherLabel" label={t('settings.anotherLabel', 'Button label')} disabled={disabled} value={success.anotherLabel} locale={locale} defaultLocale={dl} onChange={(text) => set('success', { ...success, anotherLabel: setTranslation(success.anotherLabel, locale, text, dl) })} />
            </Grid.Item>
          )}
          {success.type !== 'redirect' && (
            <Grid.Item {...full}>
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
            </Grid.Item>
          )}
        </Grid.Root>
      </Section>

      <Section
        title={t('settings.staff', 'Staff notifications')}
        description={t('settings.staffHint', 'Each rule emails the answers and a link to the submission to admin users who may read this form. A rule with a condition only sends when it holds (e.g. “department is sales”). Spam is never notified.')}
        testId="settings-staff"
        action={
          !destinationsDisabled && staff.length > 0 ? (
            <Button variant="secondary" size="S" startIcon={<Plus />} onClick={() => setStaff([...staff, { to: [] }])} disabled={staff.length >= MAX_RULES}>
              {t('settings.addRule', 'Add a notification rule')}
            </Button>
          ) : undefined
        }
      >
        {canManage && !integrations && (
          <Alert closeLabel={t('common.close', 'Close')} variant="default" title={t('settings.integrationsOnly', 'Read only')}>
            {t('settings.integrationsHint', 'Changing notifications and webhooks needs the “Read submissions” permission as well.')}
          </Alert>
        )}
        {staff.length === 0 && (
          <Box background="neutral100" hasRadius padding={6}>
            <Flex direction="column" gap={3}>
              <Typography textColor="neutral600">{t('settings.noRules', 'No one is emailed when the form is submitted.')}</Typography>
              {!destinationsDisabled && (
                <Button variant="secondary" startIcon={<Plus />} onClick={() => setStaff([{ to: [] }])}>
                  {t('settings.addRule', 'Add a notification rule')}
                </Button>
              )}
            </Flex>
          </Box>
        )}
        {staff.map((route, index) => (
          <Box key={index} padding={5} background="neutral100" hasRadius borderColor="neutral200" data-testid={`staff-rule-${index}`}>
            <Flex direction="column" alignItems="stretch" gap={4}>
              <Flex justifyContent="space-between">
                <Typography variant="sigma" textColor="neutral600" tag="h3">{t('settings.ruleN', 'Rule {n}', { n: index + 1 })}</Typography>
                {!destinationsDisabled && (
                  <IconButton label={t('settings.removeRule', 'Remove this rule')} variant="ghost" onClick={() => setStaff(staff.filter((_item, at) => at !== index))}>
                    <Trash />
                  </IconButton>
                )}
              </Flex>
              <Grid.Root gap={4}>
                <Grid.Item {...half}>
                  <StaffPicker name={`staff-to-${index}`} label={t('settings.staffTo', 'Send to')} readers={readers} disabled={destinationsDisabled} value={route.to ?? []} error={errorAt(`notifications.staff.${index}.to`)} onChange={(to) => setRule(index, (item) => ({ ...item, to }))} />
                </Grid.Item>
                <Grid.Item {...half}>
                  <SelectRow
                    name={`staff-field-${index}`}
                    label={t('settings.staffField', 'Or by the answer to')}
                    hint={routingFields.length ? t('settings.staffFieldHint', 'Map each option to admins below; a field whose options are admin addresses needs no mapping.') : t('settings.noRoutingField', 'Add a select or radio field to route by answer.')}
                    disabled={destinationsDisabled}
                    value={route.toField ?? ''}
                    options={routingOptions}
                    error={errors[`notifications.staff.${index}.toField`]}
                    onChange={(toField) => setRule(index, (item) => ({ ...item, toField: toField || undefined, toMap: toField ? (item.toField === toField ? item.toMap : {}) : undefined }))}
                  />
                </Grid.Item>
                {route.toField &&
                  optionsOf(route.toField).map((option) => (
                    <Grid.Item key={option.value} {...half}>
                      <StaffPicker
                        name={`staff-map-${index}-${option.value}`}
                        label={t('settings.staffOption', 'When “{option}” is chosen, send to', { option: option.label })}
                        readers={readers}
                        disabled={destinationsDisabled}
                        value={route.toMap?.[option.value] ?? []}
                        error={errorAt(`notifications.staff.${index}.toMap.${option.value}`)}
                        onChange={(addresses) =>
                          setRule(index, (item) => {
                            const toMap = { ...(item.toMap ?? {}) };
                            if (addresses.length) toMap[option.value] = addresses;
                            else delete toMap[option.value];
                            return { ...item, toMap };
                          })
                        }
                      />
                    </Grid.Item>
                  ))}
                {errors[`notifications.staff.${index}.toMap`] && (
                  <Grid.Item {...full}>
                    <Typography variant="pi" textColor="danger600">{errors[`notifications.staff.${index}.toMap`]}</Typography>
                  </Grid.Item>
                )}
                <Grid.Item {...full}>
                  <ConditionEditor definition={definition} locale={locale} disabled={destinationsDisabled} label={t('settings.staffWhen', 'Only when (optional)')} value={route.when as Condition | undefined} onChange={(when) => setRule(index, (item) => ({ ...item, when: when as StaffRoute['when'] }))} />
                </Grid.Item>
              </Grid.Root>
            </Flex>
          </Box>
        ))}
      </Section>

      <Section title={t('settings.confirmation', 'Confirmation to the submitter')} description={t('settings.confirmationHint', 'Sent in the language the form was filled in. {{field}} inserts an answer.')}>
        {config && config.confirmations === false && (
          <Alert closeLabel={t('common.close', 'Close')} variant="default" title={t('settings.confirmNeedsCaptchaTitle', 'Turnstile needed')}>
            {t('settings.confirmNeedsCaptcha', 'Needs Turnstile (TURNSTILE_SECRET_KEY): without it, anyone could make the site email any address.')}
          </Alert>
        )}
        <Grid.Root gap={4}>
          <Grid.Item {...half}>
            <ToggleRow name="confirmEnabled" label={t('settings.confirmEnabled', 'Send a confirmation email')} disabled={destinationsDisabled || (config?.confirmations === false && !confirmation.enabled)} checked={Boolean(confirmation.enabled)} onChange={(enabled) => setConfirmation({ enabled })} />
            {errors['notifications.confirmation.enabled'] && <Typography variant="pi" textColor="danger600">{errors['notifications.confirmation.enabled']}</Typography>}
          </Grid.Item>
          {confirmation.enabled && (
            <>
              <Grid.Item {...half}>
                <SelectRow name="confirmField" label={t('settings.confirmField', 'Email field')} hint={emailFields.length ? undefined : t('settings.noEmailField', 'Add an Email field to the form first.')} disabled={destinationsDisabled} value={confirmation.emailField ?? ''} options={fieldOptions} onChange={(emailField) => setConfirmation({ emailField: emailField || undefined })} />
              </Grid.Item>
              <Grid.Item {...full}>
                <TranslatableRow name="confirmSubject" label={t('settings.subject', 'Subject')} disabled={destinationsDisabled} value={confirmation.subject} locale={locale} defaultLocale={dl} onChange={(text) => setConfirmation({ subject: setTranslation(confirmation.subject, locale, text, dl) })} />
              </Grid.Item>
              <Grid.Item {...full}>
                <TranslatableRow name="confirmBody" label={t('settings.body', 'Message')} disabled={destinationsDisabled} value={confirmation.body} locale={locale} defaultLocale={dl} multiline onChange={(text) => setConfirmation({ body: setTranslation(confirmation.body, locale, text, dl) })} />
              </Grid.Item>
              <Grid.Item {...half}>
                <ToggleRow name="confirmAnswers" label={t('settings.includeAnswers', 'Include a copy of the answers')} disabled={destinationsDisabled} checked={Boolean(confirmation.includeAnswers)} onChange={(includeAnswers) => setConfirmation({ includeAnswers })} />
              </Grid.Item>
              <Grid.Item {...half}>
                <ToggleRow
                  name="confirmFreeText"
                  label={t('settings.includeFreeText', 'Also repeat what the visitor typed')}
                  hint={t('settings.freeTextRisk', 'Off: only chosen options, numbers and dates are piped in and listed. On: anyone can make the site send their own text (links, spam) to any address they type.')}
                  disabled={destinationsDisabled}
                  checked={Boolean(confirmation.includeFreeText)}
                  onChange={(includeFreeText) => setConfirmation({ includeFreeText })}
                />
              </Grid.Item>
            </>
          )}
        </Grid.Root>
      </Section>

      <Section title={t('settings.webhooks', 'Webhooks')} description={t('settings.webhooksHint', 'Each accepted submission is POSTed as JSON, signed with the secret (x-cms-signature, see SPEC.md §14), retried for about 4 hours.')} testId="settings-webhooks">
        <WebhookTable webhooks={value.webhooks ?? []} disabled={destinationsDisabled} errors={errors} onChange={(next) => set('webhooks', next)} />
        {integrations && form.webhooks && form.webhooks.length > 0 && <Deliveries formId={form.id} />}
      </Section>

      <Section title={t('settings.spam', 'Spam and duplicates')} description={t('settings.spamHint', 'Submissions flagged as spam are kept apart and never notified.')}>
        <Grid.Root gap={4}>
          <Grid.Item {...full}>
            <Flex gap={2}>
              <Status variant={config?.turnstile ? 'success' : 'neutral'} size="S">
                <Typography tag="span" variant="omega" fontWeight="bold">{config?.turnstile ? t('settings.turnstileOn', 'Turnstile on') : t('settings.turnstileOff', 'Turnstile off')}</Typography>
              </Status>
              <Typography variant="pi" textColor="neutral600">
                {config?.turnstile ? t('settings.turnstileOnHint', 'Visitors pass a Cloudflare Turnstile check before submitting.') : t('settings.turnstileOffHint', 'Set TURNSTILE_SECRET_KEY on the server to check visitors with Cloudflare Turnstile.')}
              </Typography>
            </Flex>
          </Grid.Item>
          <Grid.Item {...half}>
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
          </Grid.Item>
          {value.duplicates === 'email' && (
            <Grid.Item {...half}>
              <SelectRow name="duplicateField" label={t('settings.dupField', 'Email field checked')} disabled={disabled} value={value.duplicateField ?? ''} options={fieldOptions} onChange={(next) => set('duplicateField', next || null)} />
            </Grid.Item>
          )}
        </Grid.Root>
      </Section>

      <Section title={t('settings.permissions', 'Permissions')} description={t('settings.rolesHint', 'None checked: every role with the Forms permissions. Super admins always see it.')}>
        <Grid.Root gap={4}>
          <Grid.Item {...full}>
            <Field.Root name="allowedRoles">
              <Field.Label>{t('settings.roles', 'Admin roles that see this form and its submissions')}</Field.Label>
              <MultiSelect
                withTags
                disabled={disabled || rolesQuery.isLoading}
                placeholder={rolesQuery.isLoading ? t('common.loading', 'Loading…') : t('settings.rolesAll', 'Every role with the Forms permissions')}
                value={(value.allowedRoles ?? []).map(String)}
                onChange={(ids: string[]) => set('allowedRoles', ids.length ? ids.map(Number) : null)}
              >
                {roles.map((role) => (
                  <MultiSelectOption key={role.id} value={String(role.id)}>
                    {role.name}
                  </MultiSelectOption>
                ))}
              </MultiSelect>
            </Field.Root>
          </Grid.Item>
        </Grid.Root>
      </Section>

      <Section title={t('settings.retentionTitle', 'Retention')} description={t('settings.retentionSectionHint', 'Old submissions and their files are deleted automatically.')}>
        <Grid.Root gap={4}>
          <Grid.Item {...half}>
            <NumberRow
              name="retentionDays"
              label={t('settings.retention', 'Delete submissions after (days)')}
              hint={t('settings.retentionHint', 'Empty: the server default (FORMS_RETENTION_DAYS). 0: keep forever.')}
              disabled={disabled}
              value={value.retentionDays}
              onChange={(next) => set('retentionDays', next === undefined || next === null || Number.isNaN(next) ? null : Math.max(0, Math.round(next)))}
            />
          </Grid.Item>
        </Grid.Root>
      </Section>

      {canManage && (
        <Section title={t('settings.danger', 'Copy or delete')} description={t('settings.dangerHint', 'A copy starts as a draft with the same fields and settings, without submissions.')}>
          <Flex gap={2}>
            <Button variant="secondary" startIcon={<Duplicate />} onClick={() => void duplicate()}>{t('settings.duplicate', 'Duplicate the form')}</Button>
            <Button variant="danger-light" startIcon={<Trash />} onClick={() => setConfirm('delete')}>{t('settings.delete', 'Delete the form')}</Button>
          </Flex>
        </Section>
      )}

      <Dialog.Root open={confirm !== null} onOpenChange={(open: boolean) => !open && setConfirm(null)}>
        {confirm === 'delete' && (
          <ConfirmDialog title={t('settings.deleteTitle', 'Delete “{name}”?', { name: form.name })} onConfirm={async () => { setConfirm(null); await remove(); }}>
            {t('settings.deleteBody', 'The form, its versions, its {n} submission(s) and their files are deleted for good.', { n: form.submissionCount })}
          </ConfirmDialog>
        )}
        {confirm === 'regenerate' && (
          <ConfirmDialog
            title={t('settings.regenerate', 'New secret link')}
            variant="danger"
            onConfirm={async () => {
              setConfirm(null);
              await act({ regenerateToken: true }, t('settings.regenerated', 'New secret link created'));
            }}
          >
            {t('settings.regenerateConfirm', 'Make a new secret link? The current link stops working.')}
          </ConfirmDialog>
        )}
        {confirm === 'close' && (
          <ConfirmDialog
            title={t('settings.close', 'Close the form now')}
            variant="danger"
            onConfirm={async () => {
              setConfirm(null);
              await act({ formStatus: 'closed' }, t('settings.closedNow', 'The form is closed'));
            }}
          >
            {t('settings.closeConfirm', 'Visitors see the closed message until you reopen it.')}
          </ConfirmDialog>
        )}
      </Dialog.Root>
    </Flex>
  );
}
