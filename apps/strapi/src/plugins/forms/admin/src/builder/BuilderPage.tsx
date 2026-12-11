/**
 * One form: the visual builder (palette, canvas, property panel, live
 * preview), the JSON tab, the settings and the Share panel. The draft
 * definition is saved automatically (PUT with `expectedUpdatedAt`: a 409
 * means someone else saved in between, and the editor chooses whose
 * version stays); "Publish" makes it the live version.
 */
import * as React from 'react';

import { Alert, Link as DSLink, Badge, Box, Button, Field, Flex, IconButton, Modal, SingleSelect, SingleSelectOption, Tabs, TextInput, Typography } from '@strapi/design-system';
import { ArrowClockwise, ArrowLeft, ArrowsCounterClockwise, Monitor, Phone } from '@strapi/icons';
import { Layouts, Page, useFetchClient, useNotification, useRBAC } from '@strapi/strapi/admin';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';

import { BuilderError, isLocaleCode, missingTranslations, setLocales, translate, validateDefinition, type FormDefinition } from '@cms/forms';

import { ACTIONS, PLUGIN_ID } from '../../../shared/constants';
import { API, errorCode, errorLines, formatDate, type FormAdmin, type SiteConfig } from '../api';
import { canRedo, canUndo, initialState, isDirty, reducer, type Change, type Selection } from '../lib/history';
import { isTextPointer, pointerTarget } from '../lib/json';
import type { PaletteType } from '../lib/palette';
import { addFromPalette, defaultTarget, duplicateField, moveBy, moveRow, removeSelection, type Row, type Target } from '../lib/tree';
import { Preview } from '../preview/Preview';
import { SettingsPanel } from '../settings/SettingsPanel';
import { SharePanel } from '../share/SharePanel';
import { useT } from '../utils/i18n';
import { BuilderDnd, Palette, rowLabel, type RowInfo } from './Canvas';
import { JsonTab } from './JsonTab';
import { ElementProperties, FieldProperties } from './Properties';
import { PublishDialog } from './PublishDialog';

const AUTOSAVE_MS = 1200;
const HOME = `/plugins/${PLUGIN_ID}`;
type SaveState = 'saved' | 'dirty' | 'saving' | 'invalid' | 'conflict' | 'error';

export function BuilderPage() {
  const { id } = useParams();
  const navigate = useNavigate();
  const { t } = useT();
  const { get, put, post, del } = useFetchClient();
  const { toggleNotification } = useNotification();
  const { allowedActions } = useRBAC({ manage: [{ action: ACTIONS.manage, subject: null }], read: [{ action: ACTIONS.read, subject: null }] });
  const canManage = allowedActions.canManage;
  const [search, setSearch] = useSearchParams();
  const tab = search.get('tab') ?? 'build';

  const [form, setForm] = React.useState<FormAdmin | null>(null);
  const [config, setConfig] = React.useState<SiteConfig | null>(null);
  const [failed, setFailed] = React.useState(false);
  const [state, dispatch] = React.useReducer(reducer, undefined, () => initialState({ version: 1, defaultLocale: 'en', locales: ['en'], schema: { type: 'object', properties: {} }, uischema: { type: 'VerticalLayout', elements: [] } }));
  const [loaded, setLoaded] = React.useState(false);
  const [locale, setLocale] = React.useState('en');
  const [pane, setPane] = React.useState<'properties' | 'preview'>('properties');
  const [device, setDevice] = React.useState<'desktop' | 'mobile'>('desktop');
  const [saveState, setSaveState] = React.useState<SaveState>('saved');
  const [conflictAt, setConflictAt] = React.useState<string | null>(null);
  const [publishing, setPublishing] = React.useState(false);
  const [localesOpen, setLocalesOpen] = React.useState(false);
  const updatedAt = React.useRef<string | null>(null);
  const saving = React.useRef(false);

  const load = React.useCallback(
    (data: FormAdmin) => {
      setForm(data);
      updatedAt.current = data.updatedAt;
      dispatch({ type: 'load', definition: data.definition });
      setLocale((current) => (data.definition.locales.includes(current) ? current : data.definition.defaultLocale));
      setLoaded(true);
      setSaveState('saved');
      setConflictAt(null);
    },
    [],
  );

  React.useEffect(() => {
    get<{ data: FormAdmin }>(`${API}/forms/${id}`)
      .then(({ data }) => load(data.data))
      .catch(() => setFailed(true));
    get<{ data: SiteConfig }>(`${API}/config`)
      .then(({ data }) => setConfig(data.data))
      .catch(() => setConfig({ siteUrl: null, auth: true, turnstile: false }));
  }, [get, id, load]);

  const { definition } = state;
  const report = React.useMemo(() => validateDefinition(definition), [definition]);

  /** Saves the draft definition now; `force` overwrites a newer version (after a conflict). */
  const save = React.useCallback(
    async (force = false) => {
      if (!form || saving.current) return false;
      if (!report.ok) {
        setSaveState('invalid');
        return false;
      }
      saving.current = true;
      setSaveState('saving');
      const revision = state.revision;
      try {
        const { data } = await put<{ data: FormAdmin }>(`${API}/forms/${form.id}`, { definition, ...(force || !updatedAt.current ? {} : { expectedUpdatedAt: updatedAt.current }) });
        updatedAt.current = data.data.updatedAt;
        setForm((current) => (current ? { ...current, ...data.data, definition: current.definition } : data.data));
        dispatch({ type: 'saved', revision });
        setSaveState('saved');
        setConflictAt(null);
        return true;
      } catch (failure) {
        const { status, code, details } = errorCode(failure);
        if (status === 409 && code === 'CONFLICT') {
          setSaveState('conflict');
          setConflictAt(String(details?.updatedAt ?? ''));
        } else {
          setSaveState('error');
          toggleNotification({ type: 'danger', message: errorLines(failure).join(' · ') });
        }
        return false;
      } finally {
        saving.current = false;
      }
    },
    [definition, form, put, report.ok, state.revision, toggleNotification],
  );

  // Autosave once editing pauses.
  React.useEffect(() => {
    if (!loaded || !canManage || !isDirty(state) || saveState === 'conflict') return;
    setSaveState(report.ok ? 'dirty' : 'invalid');
    if (!report.ok) return;
    const timer = setTimeout(() => void save(), AUTOSAVE_MS);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state.revision, loaded, report.ok]);

  // Leaving with unsaved changes.
  React.useEffect(() => {
    const warn = (event: BeforeUnloadEvent) => {
      if (isDirty(state)) event.preventDefault();
    };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [state]);

  const apply = React.useCallback(
    (change: Change, coalesce?: string) => {
      try {
        // Run once here to report a refused edit; the reducer runs the same pure change.
        change(state.definition);
        dispatch({ type: 'apply', change, coalesce });
      } catch (failure) {
        toggleNotification({ type: 'warning', message: failure instanceof BuilderError ? failure.message : (failure as Error).message });
      }
    },
    [state.definition, toggleNotification],
  );

  // Undo / redo from the keyboard (outside text inputs, which have their own).
  React.useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement;
      if (target.closest('input, textarea, [contenteditable="true"], .cm-editor')) return;
      if (!(event.metaKey || event.ctrlKey) || tab !== 'build') return;
      if (event.key.toLowerCase() === 'z' && !event.shiftKey) {
        event.preventDefault();
        dispatch({ type: 'undo' });
      } else if ((event.key.toLowerCase() === 'z' && event.shiftKey) || event.key.toLowerCase() === 'y') {
        event.preventDefault();
        dispatch({ type: 'redo' });
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [tab]);

  // Errors and missing translations per field / element (canvas marks).
  const marks = React.useMemo(() => {
    const errors = new Map<string, number>();
    const untranslated = new Map<string, number>();
    const keyOf = (selection: Selection) => (selection ? (selection.kind === 'field' ? `f:${selection.path}` : `e:${selection.path.join('/')}`) : '');
    for (const issue of report.errors) {
      const key = keyOf(pointerTarget(definition, issue.pointer));
      if (key) errors.set(key, (errors.get(key) ?? 0) + 1);
    }
    for (const missing of missingTranslations(definition)) {
      if (!missing.locales.includes(locale)) continue;
      const pointer = `/${missing.path.join('/')}`;
      if (!isTextPointer(definition, pointer)) continue;
      const key = keyOf(pointerTarget(definition, pointer));
      if (key) untranslated.set(key, (untranslated.get(key) ?? 0) + 1);
    }
    return { errors, untranslated, keyOf };
  }, [definition, report, locale]);

  const missingByLocale = React.useMemo(() => {
    const counts: Record<string, number> = {};
    for (const missing of missingTranslations(definition)) for (const code of missing.locales) counts[code] = (counts[code] ?? 0) + 1;
    return counts;
  }, [definition]);

  const rowInfo = (row: Row): RowInfo => {
    const key = row.fieldPath ? `f:${row.fieldPath}` : `e:${row.path.join('/')}`;
    const badges: string[] = [];
    const element = row.element;
    if (row.fieldPath) {
      const required = (() => {
        const parts = row.fieldPath.split('.');
        const name = parts.pop()!;
        let container = definition.schema;
        for (const part of parts) container = container.properties?.[part]?.items ?? container;
        return (container.required ?? []).includes(name);
      })();
      if (required) badges.push(t('badge.required', 'required'));
    }
    if (element?.rule) badges.push(element.rule.effect === 'SHOW' || element.rule.effect === 'HIDE' ? t('badge.conditional', 'conditional') : t('badge.locked', 'read-only rule'));
    if (element?.['x-cms']?.requiredWhen) badges.push(t('badge.requiredWhen', 'required when…'));
    if (element?.['x-cms']?.next?.length) badges.push(t('badge.skip', 'skip logic'));
    if (marks.untranslated.get(key)) badges.push(t('badge.untranslated', 'not translated ({locale})', { locale: locale.toUpperCase() }));
    return { label: rowLabel(definition, row, locale), badges, errors: marks.errors.get(key) ?? 0 };
  };

  if (failed) return <Page.Error />;
  if (!form || !loaded) return <Page.Loading />;

  const disabled = !canManage;
  const onAdd = (type: PaletteType, target?: Target) => apply((d) => addFromPalette(d, type, target ?? defaultTarget(d, state.selection)));

  const publish = async () => {
    if (isDirty(state) && !(await save())) return;
    setPublishing(true);
    try {
      const { data } = await post<{ data: FormAdmin & { newVersion: boolean } }>(`${API}/forms/${form.id}/publish`);
      setForm((current) => ({ ...(current as FormAdmin), ...data.data, definition: (current as FormAdmin).definition }));
      updatedAt.current = data.data.updatedAt;
      toggleNotification({ type: 'success', message: data.data.newVersion ? t('builder.published', 'Published as version {n}', { n: data.data.version }) : t('builder.reopened', 'Published (no change since the last version)') });
    } catch (failure) {
      toggleNotification({ type: 'danger', message: errorLines(failure).join(' · ') });
      throw failure;
    } finally {
      setPublishing(false);
    }
  };

  const statusText: Record<SaveState, string> = {
    saved: t('save.saved', 'All changes saved'),
    dirty: t('save.dirty', 'Unsaved changes…'),
    saving: t('save.saving', 'Saving…'),
    invalid: t('save.invalid', 'Not saved: {n} error(s)', { n: report.errors.length }),
    conflict: t('save.conflict', 'Not saved: changed elsewhere'),
    error: t('save.error', 'Not saved'),
  };

  const title = translate(form.title ?? '', locale, definition.defaultLocale) || form.name;
  const selection = state.selection;

  return (
    <Page.Main>
      <Page.Title>{form.name}</Page.Title>
      <Layouts.Header
        title={form.name}
        subtitle={
          <Flex gap={2} wrap="wrap">
            <Badge variant={form.formStatus === 'published' ? 'success' : form.formStatus === 'closed' ? 'secondary' : 'neutral'}>{t(`status.${form.formStatus}`, form.formStatus)}</Badge>
            {form.version > 0 && <Badge>{t('builder.live', 'live: v{n}', { n: form.version })}</Badge>}
            {form.hasChanges && form.version > 0 && <Badge variant="warning">{t('builder.draftDiffers', 'draft differs from the live version')}</Badge>}
            <Typography variant="pi" textColor="neutral600" aria-live="polite" data-testid="save-state">{statusText[saveState]}</Typography>
          </Flex>
        }
        navigationAction={<DSLink tag={Link} to={HOME} startIcon={<ArrowLeft />}>{t('builder.allForms', 'All forms')}</DSLink>}
        primaryAction={
          <Flex gap={2}>
            <Button variant="tertiary" tag={Link} to="submissions">{t('builder.submissions', 'Submissions ({n})', { n: form.submissionCount ?? 0 })}</Button>
            {canManage && (
              <Button onClick={() => setPublishing(true)} loading={false} disabled={!report.ok} data-testid="publish">
                {t('builder.publish', 'Publish')}
              </Button>
            )}
          </Flex>
        }
      />
      <Layouts.Content>
        {saveState === 'conflict' && (
          <Box paddingBottom={4}>
            <Alert variant="danger" title={t('conflict.title', 'Someone else saved this form')} closeLabel={t('common.close', 'Close')} onClose={() => undefined}>
              <Flex direction="column" alignItems="flex-start" gap={2}>
                <Typography>{t('conflict.body', 'It was saved at {at} after you opened it. Your changes are not saved yet.', { at: formatDate(conflictAt) })}</Typography>
                <Flex gap={2}>
                  <Button variant="secondary" onClick={() => get<{ data: FormAdmin }>(`${API}/forms/${form.id}`).then(({ data }) => load(data.data))}>{t('conflict.theirs', 'Load their version (drop mine)')}</Button>
                  <Button variant="danger" onClick={() => void save(true)}>{t('conflict.mine', 'Keep mine (overwrite theirs)')}</Button>
                </Flex>
              </Flex>
            </Alert>
          </Box>
        )}
        <Tabs.Root value={tab} onValueChange={(value: string) => setSearch((params) => { params.set('tab', value); return params; }, { replace: true })}>
          <Tabs.List aria-label={t('builder.sections', 'Form sections')}>
            <Tabs.Trigger value="build">{t('tabs.build', 'Build')}</Tabs.Trigger>
            <Tabs.Trigger value="json">{t('tabs.json', 'JSON')}{report.errors.length ? ` (${report.errors.length})` : ''}</Tabs.Trigger>
            <Tabs.Trigger value="settings">{t('tabs.settings', 'Settings')}</Tabs.Trigger>
            <Tabs.Trigger value="share">{t('tabs.share', 'Share')}</Tabs.Trigger>
          </Tabs.List>
          <Box paddingTop={4}>
            <Tabs.Content value="build">
              <Flex gap={2} paddingBottom={3} wrap="wrap" justifyContent="space-between">
                <Flex gap={2} role="toolbar" aria-label={t('builder.toolbar', 'Builder')}>
                  <IconButton label={t('builder.undo', 'Undo (Ctrl+Z)')} disabled={!canUndo(state)} onClick={() => dispatch({ type: 'undo' })}><ArrowsCounterClockwise /></IconButton>
                  <IconButton label={t('builder.redo', 'Redo (Ctrl+Shift+Z)')} disabled={!canRedo(state)} onClick={() => dispatch({ type: 'redo' })}><ArrowClockwise /></IconButton>
                  <Flex gap={1} role="tablist" aria-label={t('builder.language', 'Editing language')}>
                    {definition.locales.map((code) => (
                      <Button key={code} size="S" role="tab" aria-selected={code === locale} variant={code === locale ? 'default' : 'tertiary'} onClick={() => setLocale(code)} data-testid={`locale-${code}`}>
                        {code.toUpperCase()}
                        {missingByLocale[code] ? <Badge variant="warning" marginLeft={1} title={t('builder.missing', '{n} text(s) not translated', { n: missingByLocale[code] })}>{missingByLocale[code]}</Badge> : null}
                      </Button>
                    ))}
                    {canManage && <Button size="S" variant="ghost" onClick={() => setLocalesOpen(true)}>{t('builder.languages', 'Languages…')}</Button>}
                  </Flex>
                </Flex>
                <Flex gap={1}>
                  <Button size="S" variant={pane === 'properties' ? 'secondary' : 'tertiary'} onClick={() => setPane('properties')}>{t('builder.properties', 'Properties')}</Button>
                  <Button size="S" variant={pane === 'preview' ? 'secondary' : 'tertiary'} onClick={() => setPane('preview')} data-testid="show-preview">{t('builder.preview', 'Preview')}</Button>
                  {pane === 'preview' && (
                    <>
                      <IconButton label={t('builder.desktop', 'Desktop')} variant={device === 'desktop' ? 'secondary' : 'ghost'} onClick={() => setDevice('desktop')}><Monitor /></IconButton>
                      <IconButton label={t('builder.mobile', 'Mobile')} variant={device === 'mobile' ? 'secondary' : 'ghost'} onClick={() => setDevice('mobile')}><Phone /></IconButton>
                    </>
                  )}
                </Flex>
              </Flex>
              <Flex alignItems="flex-start" gap={4}>
                <Box flex="1" style={{ minWidth: 0 }}>
                  <BuilderDnd
                    definition={definition}
                    locale={locale}
                    selection={selection}
                    disabled={disabled}
                    rowInfo={rowInfo}
                    onSelect={(next) => dispatch({ type: 'select', selection: next })}
                    onAdd={onAdd}
                    onMoveRow={(row, target) => apply((d) => moveRow(d, row, target))}
                    onMoveBy={(row, delta) => apply((d) => moveBy(d, row.path, delta) ?? d)}
                    onRemove={(target) => {
                      if (target?.kind === 'element' && target.path.length === 1 && definition.uischema.type === 'Categorization') {
                        if (!window.confirm(t('builder.confirmStep', 'Remove this step? Its fields move to the previous step.'))) return;
                      }
                      apply((d) => removeSelection(d, target));
                    }}
                    onDuplicate={(path) => apply((d) => duplicateField(d, path))}
                    palette={<Palette onAdd={(type) => onAdd(type)} disabled={disabled} />}
                  >
                    {definition.uischema.type !== 'Categorization' && (definition.uischema as { elements?: unknown[] }).elements?.length === 0 && (
                      <Box padding={6}><Typography textColor="neutral600">{t('builder.empty', 'Add fields from the left: click one, or drag it here.')}</Typography></Box>
                    )}
                  </BuilderDnd>
                </Box>
                <Box width={pane === 'preview' && device === 'desktop' ? '46%' : '420px'} style={{ flexShrink: 0, position: 'sticky', top: 16, maxHeight: 'calc(100vh - 120px)', overflowY: 'auto' }} background="neutral0" padding={4} hasRadius shadow="tableShadow">
                  {pane === 'preview' ? (
                    <Flex direction="column" alignItems="stretch" gap={2}>
                      <Typography variant="pi" textColor="neutral600">{t('builder.previewHint', 'Preview in {locale}: conditions, steps, calculations and checks work as on the site. Nothing is sent.', { locale: locale.toUpperCase() })}</Typography>
                      <Preview definition={definition} locale={locale} device={device} title={title} />
                    </Flex>
                  ) : selection?.kind === 'field' ? (
                    <FieldProperties key={selection.path} definition={definition} locale={locale} apply={apply} disabled={disabled} fieldPath={selection.path} onRenamed={(path) => dispatch({ type: 'select', selection: { kind: 'field', path } })} />
                  ) : selection?.kind === 'element' && selection.path.length ? (
                    <ElementProperties key={selection.path.join('/')} definition={definition} locale={locale} apply={apply} disabled={disabled} path={selection.path} />
                  ) : (
                    <FormProperties definition={definition} locale={locale} apply={apply} disabled={disabled} />
                  )}
                </Box>
              </Flex>
            </Tabs.Content>
            <Tabs.Content value="json">
              <JsonTab
                definition={definition}
                disabled={disabled}
                onReplace={(next) => dispatch({ type: 'replace', definition: next, coalesce: 'json' })}
                onGoTo={(target) => {
                  dispatch({ type: 'select', selection: target });
                  setPane('properties');
                  setSearch((params) => { params.set('tab', 'build'); return params; }, { replace: true });
                }}
              />
            </Tabs.Content>
            <Tabs.Content value="settings">
              <SettingsPanel
                form={form}
                definition={definition}
                config={config}
                canManage={canManage}
                onSaved={(data) => {
                  updatedAt.current = data.updatedAt;
                  setForm((current) => ({ ...(current as FormAdmin), ...data, definition: (current as FormAdmin).definition }));
                }}
                onDeleted={() => navigate(HOME)}
                onDuplicated={(copy) => navigate(`${HOME}/forms/${copy}`)}
                onDelete={() => del(`${API}/forms/${form.id}`)}
              />
            </Tabs.Content>
            <Tabs.Content value="share">
              <SharePanel form={form} definition={definition} config={config} />
            </Tabs.Content>
          </Box>
        </Tabs.Root>
        <PublishDialog formId={form.id} version={form.version} definition={definition} open={publishing} onOpenChange={setPublishing} onPublish={publish} blocked={!report.ok} />
        <LocalesDialog open={localesOpen} onOpenChange={setLocalesOpen} definition={definition} onApply={(locales, defaultLocale) => apply((d) => setLocales(d, locales, defaultLocale))} />
      </Layouts.Content>
    </Page.Main>
  );
}

/** Form-wide texts shown when nothing is selected: buttons and progress. */
function FormProperties({ definition, locale, apply, disabled }: { definition: FormDefinition; locale: string; apply: (change: Change, coalesce?: string) => void; disabled: boolean }) {
  const { t } = useT();
  const settings = definition.settings ?? {};
  const setLabel = (key: 'submitLabel' | 'nextLabel' | 'previousLabel', value: string) =>
    apply((d) => {
      const current = d.settings?.[key];
      const map = typeof current === 'string' ? { [d.defaultLocale]: current } : { ...(current ?? {}) };
      if (value) map[locale] = value;
      else delete map[locale];
      const next = { ...(d.settings ?? {}), [key]: map };
      if (!Object.keys(map).length) delete next[key];
      return { ...d, settings: next };
    }, `${key}:${locale}`);
  const text = (key: 'submitLabel' | 'nextLabel' | 'previousLabel') => {
    const value = settings[key];
    return typeof value === 'string' ? (locale === definition.defaultLocale ? value : '') : (value?.[locale] ?? '');
  };
  return (
    <Flex direction="column" alignItems="stretch" gap={3} data-testid="form-properties">
      <Typography variant="delta">{t('formProps.title', 'The whole form')}</Typography>
      <Typography variant="pi" textColor="neutral600">{t('formProps.hint', 'Select a field or an element on the left to edit it.')}</Typography>
      {(['submitLabel', 'nextLabel', 'previousLabel'] as const).map((key) => (
        <Field.Root key={key} name={key}>
          <Field.Label>{{ submitLabel: t('formProps.submit', 'Submit button'), nextLabel: t('formProps.next', '“Next” button (steps)'), previousLabel: t('formProps.previous', '“Back” button (steps)') }[key]}</Field.Label>
          <TextInput disabled={disabled} value={text(key)} placeholder={{ submitLabel: 'Submit / Envoyer', nextLabel: 'Next / Suivant', previousLabel: 'Back / Retour' }[key]} onChange={(event: React.ChangeEvent<HTMLInputElement>) => setLabel(key, event.target.value)} />
        </Field.Root>
      ))}
      <Field.Root name="progress">
        <Field.Label>{t('formProps.progress', 'Progress (multi-step forms)')}</Field.Label>
        <SingleSelect disabled={disabled} value={settings.progress ?? 'steps'} onChange={(progress: string | number) => apply((d) => ({ ...d, settings: { ...(d.settings ?? {}), progress: progress as 'steps' | 'bar' | 'none' } }))}>
          <SingleSelectOption value="steps">{t('formProps.progressSteps', 'Step markers')}</SingleSelectOption>
          <SingleSelectOption value="bar">{t('formProps.progressBar', 'Progress bar')}</SingleSelectOption>
          <SingleSelectOption value="none">{t('formProps.progressNone', 'None')}</SingleSelectOption>
        </SingleSelect>
      </Field.Root>
      <Field.Root name="resume" hint={t('formProps.resumeHint', 'Answers are kept in the visitor’s browser until they submit.')}>
        <Field.Label>{t('formProps.resume', 'Resume after a reload')}</Field.Label>
        <SingleSelect disabled={disabled} value={settings.resume === false ? 'no' : 'yes'} onChange={(value: string | number) => apply((d) => ({ ...d, settings: { ...(d.settings ?? {}), resume: value === 'yes' } }))}>
          <SingleSelectOption value="yes">{t('inputs.on', 'Yes')}</SingleSelectOption>
          <SingleSelectOption value="no">{t('inputs.off', 'No')}</SingleSelectOption>
        </SingleSelect>
        <Field.Hint />
      </Field.Root>
    </Flex>
  );
}

function LocalesDialog({ open, onOpenChange, definition, onApply }: { open: boolean; onOpenChange: (open: boolean) => void; definition: FormDefinition; onApply: (locales: string[], defaultLocale: string) => void }) {
  const { t } = useT();
  const [locales, setLocalesState] = React.useState(definition.locales);
  const [defaultLocale, setDefault] = React.useState(definition.defaultLocale);
  const [code, setCode] = React.useState('');
  React.useEffect(() => {
    if (open) {
      setLocalesState(definition.locales);
      setDefault(definition.defaultLocale);
    }
  }, [open, definition.locales, definition.defaultLocale]);
  return (
    <Modal.Root open={open} onOpenChange={onOpenChange}>
      <Modal.Content>
        <Modal.Header>
          <Modal.Title>{t('locales.title', 'Languages of the form')}</Modal.Title>
        </Modal.Header>
        <Modal.Body>
          <Flex direction="column" alignItems="stretch" gap={3}>
            {locales.map((locale) => (
              <Flex key={locale} gap={2}>
                <Box flex="1"><Typography fontWeight="semiBold">{locale.toUpperCase()}</Typography></Box>
                {locale === defaultLocale ? (
                  <Badge>{t('locales.default', 'default')}</Badge>
                ) : (
                  <>
                    <Button size="S" variant="tertiary" onClick={() => setDefault(locale)}>{t('locales.makeDefault', 'Make default')}</Button>
                    <Button size="S" variant="danger-light" onClick={() => setLocalesState(locales.filter((item) => item !== locale))}>{t('locales.remove', 'Remove')}</Button>
                  </>
                )}
              </Flex>
            ))}
            <Flex gap={2} alignItems="flex-end">
              <Field.Root name="new-locale" hint={t('locales.hint', 'A language code: de, es, pt-BR… Texts in a removed language are kept, unused.')}>
                <Field.Label>{t('locales.add', 'Add a language')}</Field.Label>
                <TextInput value={code} onChange={(event: React.ChangeEvent<HTMLInputElement>) => setCode(event.target.value.trim())} />
                <Field.Hint />
              </Field.Root>
              <Button variant="secondary" disabled={!isLocaleCode(code) || locales.includes(code)} onClick={() => { setLocalesState([...locales, code]); setCode(''); }}>{t('locales.addButton', 'Add')}</Button>
            </Flex>
          </Flex>
        </Modal.Body>
        <Modal.Footer>
          <Modal.Close><Button variant="tertiary">{t('common.cancel', 'Cancel')}</Button></Modal.Close>
          <Button onClick={() => { onApply(locales, defaultLocale); onOpenChange(false); }}>{t('common.apply', 'Apply')}</Button>
        </Modal.Footer>
      </Modal.Content>
    </Modal.Root>
  );
}

