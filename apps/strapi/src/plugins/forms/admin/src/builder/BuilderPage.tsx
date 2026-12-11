/**
 * One form: the visual builder (palette, canvas, property panel), the Logic
 * and JSON tabs, the settings and the Share panel, under the shared form
 * header (FormHeader: status, tabs, Save / Publish).
 *
 * State lives in a small store (./store) so an edit re-renders only what
 * shows it. The draft is saved automatically once editing pauses (PUT with
 * `expectedUpdatedAt`): network and server errors retry with backoff, a
 * refused definition is marked on its fields, a 409 opens the conflict
 * dialog. A copy of unsaved changes stays in sessionStorage and comes back
 * after a crash or a reload; leaving with unsaved changes asks first.
 * Heavy parts (Logic, JSON, Settings, Share, preview) are lazy chunks.
 */
import * as React from 'react';

import { Box, Button, Dialog, Flex, Grid, IconButton, Menu, Typography } from '@strapi/design-system';
import { ArrowClockwise, ArrowsCounterClockwise, Clock, Eye, More, WarningCircle } from '@strapi/icons';
import { ConfirmDialog, Page, useFetchClient, useNotification, useRBAC } from '@strapi/strapi/admin';
import { useBlocker, useNavigate, useParams, useSearchParams } from 'react-router-dom';

import { findReferences, validateDefinition, type FormDefinition } from '@cms/forms';

import { ACTIONS, PLUGIN_ID } from '../../../shared/constants';
import { API, errorCode, errorLines, formatDate, type FormAdmin, type Schedule, type ScheduleAction, type SiteConfig } from '../api';
import { ErrorBoundary } from '../components/ErrorBoundary';
import { FormHeader, type FormTab } from '../components/FormHeader';
import { backupDiffers, clearBackup, readBackup, writeBackup } from '../lib/backup';
import { canRedo, canUndo, initialState, isDirty, type Selection } from '../lib/history';
import { serverErrorPointers } from '../lib/marks';
import { AUTOSAVE_MS, classifySaveFailure, retryDelay } from '../lib/save';
import { headerSchedule } from '../lib/schedule';
import { removeSelection } from '../lib/tree';
import { useT } from '../utils/i18n';
import { BuilderDnd, Canvas, Palette } from './Canvas';
import { LocalePicker } from './LocalePicker';
import { PANEL_TITLE_ID, PropertiesPanel } from './Panel';
import { PublishDialog } from './PublishDialog';
import { ScheduleDialog, ScheduleIndicator, useScheduleApi } from './Schedule';
import { BuilderStoreProvider, CheckProvider, createBuilderStore, EditorProvider, useBuilder, useBuilderStore, useCheck } from './store';

const LogicTab = React.lazy(() => import('./LogicTab'));
const JsonTab = React.lazy(() => import('./JsonTab'));
const PreviewModal = React.lazy(() => import('../preview/PreviewModal'));
const SettingsPanel = React.lazy(() => import('../settings/SettingsPanel').then((module) => ({ default: module.SettingsPanel })));
const SharePanel = React.lazy(() => import('../share/SharePanel').then((module) => ({ default: module.SharePanel })));

const HOME = `/plugins/${PLUGIN_ID}`;
const BACKUP_MS = 300;
const BUILDER_TABS = ['build', 'logic', 'json', 'settings', 'share'] as const;
type BuilderTab = (typeof BUILDER_TABS)[number];
type SaveState = 'saved' | 'dirty' | 'saving' | 'retrying' | 'invalid' | 'conflict' | 'error';

const EMPTY: FormDefinition = { version: 1, defaultLocale: 'en', locales: ['en'], schema: { type: 'object', properties: {} }, uischema: { type: 'VerticalLayout', elements: [] } };

export function BuilderPage() {
  const { id } = useParams();
  const { get } = useFetchClient();
  const [store] = React.useState(() => createBuilderStore(initialState(EMPTY)));
  const [form, setForm] = React.useState<FormAdmin | null>(null);
  const [failed, setFailed] = React.useState(false);
  const [restored, setRestored] = React.useState<{ baseUpdatedAt: string | null } | null>(null);

  React.useEffect(() => {
    const controller = new AbortController();
    setFailed(false);
    get<{ data: FormAdmin }>(`${API}/forms/${id}`, { signal: controller.signal })
      .then(({ data }) => {
        const loaded = data?.data;
        if (!loaded?.definition) throw new Error('No form');
        store.dispatch({ type: 'load', definition: loaded.definition });
        // Unsaved changes of this tab from before a crash or a reload.
        const backup = readBackup(loaded.id);
        if (backup && backupDiffers(backup, loaded.definition)) {
          store.dispatch({ type: 'replace', definition: backup.definition });
          setRestored({ baseUpdatedAt: backup.baseUpdatedAt });
        } else if (backup) clearBackup(loaded.id);
        setForm(loaded);
      })
      .catch(() => !controller.signal.aborted && setFailed(true));
    return () => controller.abort();
  }, [get, id, store]);

  if (failed) return <Page.Error />;
  if (!form) return <Page.Loading />;
  return (
    <BuilderStoreProvider value={store}>
      <Builder form={form} setForm={setForm} restored={restored} />
    </BuilderStoreProvider>
  );
}

interface BuilderProps {
  form: FormAdmin;
  setForm: React.Dispatch<React.SetStateAction<FormAdmin | null>>;
  restored: { baseUpdatedAt: string | null } | null;
}

function Builder({ form, setForm, restored }: BuilderProps) {
  const navigate = useNavigate();
  const { t } = useT();
  const store = useBuilderStore();
  const { get, put, post, del } = useFetchClient();
  const { toggleNotification } = useNotification();
  const { allowedActions } = useRBAC({ manage: [{ action: ACTIONS.manage, subject: null }], read: [{ action: ACTIONS.read, subject: null }] });
  const canManage = allowedActions.canManage;
  const [search, setSearch] = useSearchParams();
  const requested = search.get('tab');
  const tab: BuilderTab = (BUILDER_TABS as readonly string[]).includes(requested ?? '') ? (requested as BuilderTab) : 'build';

  const [config, setConfig] = React.useState<SiteConfig | null>(null);
  const [locale, setLocale] = React.useState(() => store.getState().definition.defaultLocale);
  const [saveState, setSaveState] = React.useState<SaveState>(() => (isDirty(store.getState()) ? 'dirty' : 'saved'));
  const [conflictAt, setConflictAt] = React.useState<string | null>(null);
  const [serverPointers, setServerPointers] = React.useState<string[]>([]);
  const [publishing, setPublishing] = React.useState(false);
  const [previewOpen, setPreviewOpen] = React.useState(false);
  const [scheduling, setScheduling] = React.useState<ScheduleAction | null>(null);
  const [pendingRemove, setPendingRemove] = React.useState<Selection>(null);
  const updatedAt = React.useRef<string | null>(restored ? restored.baseUpdatedAt ?? form.updatedAt : form.updatedAt);
  const saving = React.useRef<Promise<boolean> | null>(null);
  const timer = React.useRef<ReturnType<typeof setTimeout>>();
  const attempt = React.useRef(0);
  const restoredSaved = React.useRef(false);
  const stateRef = React.useRef(saveState);
  stateRef.current = saveState;
  const scheduleApi = useScheduleApi(form.id);

  React.useEffect(() => {
    const controller = new AbortController();
    get<{ data: SiteConfig }>(`${API}/config`, { signal: controller.signal })
      .then(({ data }) => setConfig(data?.data ?? { siteUrl: null, auth: true, turnstile: false }))
      .catch(() => !controller.signal.aborted && setConfig({ siteUrl: null, auth: true, turnstile: false }));
    return () => controller.abort();
  }, [get]);

  React.useEffect(() => {
    if (restored) toggleNotification({ type: 'info', message: t('backup.restored', 'Unsaved changes from this tab were restored.') });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  /** Saves the draft now; `force` overwrites a newer version (after a conflict). Never runs twice at once. */
  const save = React.useCallback(
    async (force = false): Promise<boolean> => {
      if (!canManage) return false;
      if (saving.current) {
        await saving.current;
        if (!isDirty(store.getState())) return true;
      }
      const run = async () => {
        clearTimeout(timer.current);
        const { definition, revision } = store.getState();
        if (!force && !isDirty(store.getState())) {
          setSaveState('saved');
          return true;
        }
        if (!validateDefinition(definition).ok) {
          setSaveState('invalid');
          return false;
        }
        setSaveState('saving');
        try {
          const { data } = await put<{ data: FormAdmin }>(`${API}/forms/${form.id}`, { definition, ...(force || !updatedAt.current ? {} : { expectedUpdatedAt: updatedAt.current }) });
          const saved = data?.data;
          if (saved?.updatedAt) updatedAt.current = saved.updatedAt;
          setForm((current) => (current ? { ...current, ...(saved ?? {}), definition: current.definition } : current));
          store.dispatch({ type: 'saved', revision });
          attempt.current = 0;
          setServerPointers((current) => (current.length ? [] : current));
          setConflictAt(null);
          if (isDirty(store.getState())) {
            setSaveState('dirty');
            timer.current = setTimeout(() => void save(), AUTOSAVE_MS);
          } else {
            setSaveState('saved');
            clearBackup(form.id);
          }
          return true;
        } catch (failure) {
          const { status, code, details } = errorCode(failure);
          const kind = classifySaveFailure(status, code);
          if (kind === 'conflict') {
            setSaveState('conflict');
            setConflictAt(String(details?.updatedAt ?? ''));
          } else if (kind === 'invalid') {
            setSaveState('invalid');
            setServerPointers(serverErrorPointers(details));
            toggleNotification({ type: 'danger', message: errorLines(failure).join(' · ') });
          } else if (kind === 'forbidden') {
            setSaveState('error');
            toggleNotification({ type: 'danger', message: errorLines(failure).join(' · ') });
          } else {
            attempt.current += 1;
            setSaveState('retrying');
            timer.current = setTimeout(() => void save(), retryDelay(attempt.current));
          }
          return false;
        }
      };
      const promise = run();
      saving.current = promise;
      try {
        return await promise;
      } finally {
        saving.current = null;
      }
    },
    [canManage, form.id, put, setForm, store, toggleNotification],
  );

  const saveRef = React.useRef(save);
  saveRef.current = save;

  // Autosave once editing pauses, and keep a copy of unsaved changes in the tab.
  React.useEffect(() => {
    let backupTimer: ReturnType<typeof setTimeout> | undefined;
    let last = store.getState().definition;
    const onChange = () => {
      const state = store.getState();
      if (state.definition === last) return;
      last = state.definition;
      if (!isDirty(state)) return;
      clearTimeout(backupTimer);
      backupTimer = setTimeout(() => writeBackup(form.id, { definition: store.getState().definition, baseUpdatedAt: updatedAt.current }), BACKUP_MS);
      if (!canManage || stateRef.current === 'conflict') return;
      setSaveState('dirty');
      attempt.current = 0;
      clearTimeout(timer.current);
      timer.current = setTimeout(() => void saveRef.current(), AUTOSAVE_MS);
    };
    const unsubscribe = store.subscribe(onChange);
    // A restored backup is unsaved: save it (or meet the conflict) once.
    if (restored && canManage && !restoredSaved.current) {
      restoredSaved.current = true;
      timer.current = setTimeout(() => void saveRef.current(), AUTOSAVE_MS);
    }
    return () => {
      unsubscribe();
      clearTimeout(backupTimer);
      clearTimeout(timer.current);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [store, canManage, form.id]);

  // Leaving the page with unsaved changes: the browser asks (reload, close); in-app links ask with a dialog.
  React.useEffect(() => {
    const warn = (event: BeforeUnloadEvent) => {
      if (isDirty(store.getState())) event.preventDefault();
    };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [store]);
  const blocker = useBlocker(({ currentLocation, nextLocation }) => currentLocation.pathname !== nextLocation.pathname && isDirty(store.getState()));

  // Undo / redo from the keyboard (outside text inputs, which have their own).
  React.useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement;
      if (target.closest('input, textarea, [contenteditable="true"], .cm-editor, [role="dialog"]')) return;
      if (!(event.metaKey || event.ctrlKey) || (tab !== 'build' && tab !== 'logic')) return;
      const key = event.key.toLowerCase();
      if (key === 'z' && !event.shiftKey) {
        event.preventDefault();
        store.dispatch({ type: 'undo' });
      } else if ((key === 'z' && event.shiftKey) || key === 'y') {
        event.preventDefault();
        store.dispatch({ type: 'redo' });
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [store, tab]);

  const reloadTheirs = async () => {
    try {
      const { data } = await get<{ data: FormAdmin }>(`${API}/forms/${form.id}`);
      const loaded = data.data;
      updatedAt.current = loaded.updatedAt;
      store.dispatch({ type: 'load', definition: loaded.definition });
      clearBackup(form.id);
      setForm(loaded);
      setConflictAt(null);
      setServerPointers([]);
      setSaveState('saved');
    } catch (failure) {
      toggleNotification({ type: 'danger', message: errorLines(failure).join(' · ') });
    }
  };

  const publish = async () => {
    if (isDirty(store.getState()) && !(await save())) throw new Error('not saved');
    try {
      const { data } = await post<{ data: FormAdmin & { newVersion: boolean } }>(`${API}/forms/${form.id}/publish`);
      setForm((current) => (current ? { ...current, ...data.data, definition: current.definition } : current));
      if (data.data.updatedAt) updatedAt.current = data.data.updatedAt;
      toggleNotification({ type: 'success', message: data.data.newVersion ? t('builder.published', 'Published as version {n}', { n: data.data.version }) : t('builder.reopened', 'Published (no change since the last version)') });
    } catch (failure) {
      setServerPointers(serverErrorPointers(errorCode(failure).details));
      toggleNotification({ type: 'danger', message: errorLines(failure).join(' · ') });
      throw failure;
    }
  };

  const onSchedules = (schedules: Schedule[]) => setForm((current) => (current ? { ...current, schedules } : current));
  const schedulePublish = async (at: Date) => {
    if (isDirty(store.getState()) && !(await save())) return false;
    const schedules = await scheduleApi.create('publish', at);
    if (!schedules) return false;
    onSchedules(schedules);
    toggleNotification({ type: 'success', message: t('schedule.done', 'Scheduled.') });
    return true;
  };

  /** Removing asks first for a step, or a field other logic tests (CTB-like). */
  const requestRemove = React.useCallback(
    (selection: Selection) => {
      if (!selection) return;
      const { definition } = store.getState();
      const isStep = selection.kind === 'element' && selection.path.length === 1 && definition.uischema.type === 'Categorization';
      let referenced = false;
      try {
        referenced = selection.kind === 'field' && findReferences(definition, selection.path).length > 0;
      } catch {
        referenced = false;
      }
      if (isStep || referenced) setPendingRemove(selection);
      else store.dispatch({ type: 'apply', change: (d) => removeSelection(d, selection) });
    },
    [store],
  );
  const edit = React.useCallback(
    (selection: Selection) => {
      store.dispatch({ type: 'select', selection });
      requestAnimationFrame(() => document.getElementById(PANEL_TITLE_ID)?.focus());
    },
    [store],
  );
  const goTo = React.useCallback(
    (selection: Selection) => {
      store.dispatch({ type: 'select', selection });
      setSearch((params) => {
        params.delete('tab');
        return params;
      });
    },
    [setSearch, store],
  );

  const statusText: Record<SaveState, string> = {
    saved: t('save.saved', 'All changes saved'),
    dirty: t('save.dirty', 'Unsaved changes…'),
    saving: t('save.saving', 'Saving…'),
    retrying: t('save.retrying', 'Not saved yet: trying again…'),
    invalid: t('save.invalidShort', 'Not saved: fix the errors marked on the fields'),
    conflict: t('save.conflict', 'Not saved: changed elsewhere'),
    error: t('save.error', 'Not saved'),
  };
  const schedule = headerSchedule(form);
  const reloadPage = React.useMemo(() => ({ label: t('boundary.reload', 'Reload the page (unsaved changes are kept)'), onClick: () => window.location.reload() }), [t]);
  const editor = React.useMemo(() => ({ locale, disabled: !canManage }), [locale, canManage]);

  return (
    <EditorProvider value={editor}>
      <CheckProvider locale={locale} serverPointers={serverPointers}>
        <Page.Main>
          <FormHeader
            form={form}
            active={tab as FormTab}
            subtitle={
              <Flex gap={2} wrap="wrap" paddingTop={1}>
                <Typography variant="pi" textColor={saveState === 'saved' ? 'neutral600' : saveState === 'invalid' || saveState === 'error' || saveState === 'conflict' ? 'danger600' : 'neutral800'} aria-live="polite" data-testid="save-state">
                  {statusText[saveState]}
                </Typography>
                {form.version > 0 && <Typography variant="pi" textColor="neutral600">· {t('builder.live', 'live: v{n}', { n: form.version })}</Typography>}
                {form.hasChanges && form.version > 0 && <Typography variant="pi" textColor="neutral600">· {t('builder.draftDiffers', 'draft differs from the live version')}</Typography>}
              </Flex>
            }
            actions={
              <Flex gap={2} wrap="wrap">
                <ScheduleIndicator form={form} onSchedules={onSchedules} />
                {canManage && (
                  <Menu.Root>
                    <Menu.Trigger tag={IconButton} icon={<More />} variant="tertiary" label={t('builder.moreActions', 'More actions')} data-testid="header-more" />
                    <Menu.Content popoverPlacement="bottom-end">
                      <Menu.Item startIcon={<Clock />} disabled={schedule.scheduled.has('close')} onSelect={() => setScheduling('close')}>{t('schedule.closeAction', 'Schedule closing…')}</Menu.Item>
                      <Menu.Item startIcon={<Clock />} disabled={schedule.scheduled.has('open')} onSelect={() => setScheduling('open')}>{t('schedule.openAction', 'Schedule reopening…')}</Menu.Item>
                    </Menu.Content>
                  </Menu.Root>
                )}
                <Button variant="tertiary" startIcon={<Eye />} onClick={() => setPreviewOpen(true)} data-testid="show-preview">
                  {t('builder.preview', 'Preview')}
                </Button>
                {canManage && (
                  <>
                    <Button variant="secondary" loading={saveState === 'saving'} disabled={saveState === 'saved' || saveState === 'conflict'} onClick={() => void save()} data-testid="save">
                      {t('builder.save', 'Save')}
                    </Button>
                    <PublishButton onClick={() => setPublishing(true)} />
                  </>
                )}
              </Flex>
            }
          >
            <ErrorBoundary label={t('boundary.tab', 'This tab stopped working')} action={reloadPage} resetKey={tab}>
              <React.Suspense fallback={<Page.Loading />}>
                {tab === 'build' && <BuildTab onRemove={requestRemove} onEdit={edit} onLocale={setLocale} reloadPage={reloadPage} />}
                {tab === 'logic' && (
                  <Flex direction="column" alignItems="stretch" gap={4}>
                    <Toolbar onLocale={setLocale} />
                    <LogicTab />
                  </Flex>
                )}
                {tab === 'json' && <JsonTab onGoTo={goTo} />}
                {tab === 'settings' && (
                  <SettingsPanel
                    form={form}
                    definition={store.getState().definition}
                    config={config}
                    canManage={canManage}
                    onSaved={(data: FormAdmin) => {
                      if (data.updatedAt) updatedAt.current = data.updatedAt;
                      setForm((current) => (current ? { ...current, ...data, definition: current.definition } : current));
                    }}
                    onDeleted={() => {
                      clearBackup(form.id);
                      navigate(HOME);
                    }}
                    onDuplicated={(copy: number) => navigate(`${HOME}/forms/${copy}`)}
                    onDelete={() => del(`${API}/forms/${form.id}`)}
                  />
                )}
                {tab === 'share' && <SharePanel form={form} definition={store.getState().definition} config={config} />}
              </React.Suspense>
            </ErrorBoundary>
          </FormHeader>

          {publishing && (
            <PublishDialog
              formId={form.id}
              version={form.version}
              definition={store.getState().definition}
              open
              onOpenChange={setPublishing}
              onPublish={publish}
              onSchedule={schedulePublish}
              blocked={!validateDefinition(store.getState().definition).ok}
            />
          )}
          {scheduling && <ScheduleDialog form={form} action={scheduling} open onOpenChange={(open) => !open && setScheduling(null)} onScheduled={onSchedules} />}
          {previewOpen && (
            <React.Suspense fallback={null}>
              <PreviewModal open onOpenChange={setPreviewOpen} title={form.title} />
            </React.Suspense>
          )}

          <Dialog.Root open={saveState === 'conflict'}>
            <Dialog.Content>
              <Dialog.Header>{t('conflict.title', 'Someone else saved this form')}</Dialog.Header>
              <Dialog.Body icon={<WarningCircle fill="danger600" />}>
                <Typography textAlign="center">{t('conflict.body', 'It was saved at {at} after you opened it. Your changes are not saved yet.', { at: formatDate(conflictAt) })}</Typography>
              </Dialog.Body>
              <Dialog.Footer>
                <Button fullWidth variant="tertiary" onClick={() => void reloadTheirs()} data-testid="conflict-theirs">{t('conflict.theirs', 'Load their version (drop mine)')}</Button>
                <Button fullWidth variant="danger-light" onClick={() => void save(true)} data-testid="conflict-mine">{t('conflict.mine', 'Keep mine (overwrite theirs)')}</Button>
              </Dialog.Footer>
            </Dialog.Content>
          </Dialog.Root>

          <Dialog.Root open={pendingRemove !== null} onOpenChange={(open: boolean) => !open && setPendingRemove(null)}>
            <ConfirmDialog
              onConfirm={() => {
                const selection = pendingRemove;
                setPendingRemove(null);
                if (selection) store.dispatch({ type: 'apply', change: (d) => removeSelection(d, selection) });
              }}
            >
              {pendingRemove?.kind === 'element' ? t('builder.confirmStep', 'Remove this step? Its fields move to the previous step.') : t('builder.confirmReferenced', 'Other fields’ conditions or formulas use this field. Remove it and the logic that tests it?')}
            </ConfirmDialog>
          </Dialog.Root>

          {blocker.state === 'blocked' && (
            <Dialog.Root open onOpenChange={(open: boolean) => !open && blocker.reset?.()}>
              <ConfirmDialog onConfirm={() => blocker.proceed?.()} onCancel={() => blocker.reset?.()}>
                {t('builder.leave', 'Some changes are not saved yet. Leave anyway? (They stay in this tab and come back when you return.)')}
              </ConfirmDialog>
            </Dialog.Root>
          )}
        </Page.Main>
      </CheckProvider>
    </EditorProvider>
  );
}

/** Publish, disabled while the (debounced) check finds errors. */
function PublishButton({ onClick }: { onClick: () => void }) {
  const { t } = useT();
  const { report } = useCheck();
  return (
    <Button onClick={onClick} disabled={!report.ok} data-testid="publish">
      {t('builder.publish', 'Publish')}
    </Button>
  );
}

/** Undo / redo and the editing language. */
function Toolbar({ onLocale }: { onLocale: (locale: string) => void }) {
  const { t } = useT();
  const store = useBuilderStore();
  const undo = useBuilder(canUndo);
  const redo = useBuilder(canRedo);
  return (
    <Flex justifyContent="space-between" gap={2} wrap="wrap" role="toolbar" aria-label={t('builder.toolbar', 'Builder')}>
      <Flex gap={1}>
        <IconButton label={t('builder.undo', 'Undo (Ctrl+Z)')} variant="tertiary" disabled={!undo} onClick={() => store.dispatch({ type: 'undo' })} data-testid="undo">
          <ArrowsCounterClockwise />
        </IconButton>
        <IconButton label={t('builder.redo', 'Redo (Ctrl+Shift+Z)')} variant="tertiary" disabled={!redo} onClick={() => store.dispatch({ type: 'redo' })} data-testid="redo">
          <ArrowClockwise />
        </IconButton>
      </Flex>
      <LocalePicker onChange={onLocale} />
    </Flex>
  );
}

const Sticky = ({ children }: { children: React.ReactNode }) => (
  <Box style={{ position: 'sticky', top: 16, maxHeight: 'calc(100dvh - 32px)', overflowY: 'auto' }} width="100%">
    {children}
  </Box>
);

/** Palette | canvas | panel, in one drag-and-drop context. */
function BuildTab({ onRemove, onEdit, onLocale, reloadPage }: { onRemove: (selection: Selection) => void; onEdit: (selection: Selection) => void; onLocale: (locale: string) => void; reloadPage: { label: string; onClick: () => void } }) {
  const { t } = useT();
  return (
    <Flex direction="column" alignItems="stretch" gap={4}>
      <Toolbar onLocale={onLocale} />
      <BuilderDnd>
        <Grid.Root gap={4}>
          <Grid.Item col={3} m={3} xs={12} direction="column" alignItems="stretch">
            <Sticky>
              <Box background="neutral0" hasRadius shadow="tableShadow" padding={4}>
                <ErrorBoundary label={t('boundary.palette', 'The field types stopped working')} action={reloadPage}>
                  <Palette />
                </ErrorBoundary>
              </Box>
            </Sticky>
          </Grid.Item>
          <Grid.Item col={5} m={5} xs={12} direction="column" alignItems="stretch">
            <ErrorBoundary label={t('boundary.canvas', 'The form outline stopped working')} action={reloadPage} >
              <Canvas onRemove={onRemove} onEdit={onEdit} />
            </ErrorBoundary>
          </Grid.Item>
          <Grid.Item col={4} m={4} xs={12} direction="column" alignItems="stretch">
            <Sticky>
              <ErrorBoundary label={t('boundary.panel', 'The settings panel stopped working')} action={reloadPage}>
                <PropertiesPanel />
              </ErrorBoundary>
            </Sticky>
          </Grid.Item>
        </Grid.Root>
      </BuilderDnd>
    </Flex>
  );
}

