/**
 * One submission, as the Content Manager's edit view
 * (`forms/:id/submissions/:documentId`, the staff emails' link): the header
 * (date, status, back to the table, previous / next, print, delete), the
 * answers grouped by step and section in cards, and on the right the
 * "Information" panel (status, assignee, dates, version, language, source
 * page) and the internal notes. Previous / next follow the table's query
 * (kept in the URL); keys: J / K or Alt + arrows, Escape back to the table.
 * Buttons follow the user's permissions.
 */
import * as React from 'react';

import { Box, Button, Combobox, ComboboxOption, Dialog, Divider, Field, Flex, Grid, IconButton, Loader, Menu, SingleSelect, SingleSelectOption, Textarea, Typography } from '@strapi/design-system';
import { ChevronLeft, ChevronRight, More, Trash } from '@strapi/icons';
import { BackButton, ConfirmDialog, Layouts, Page, useFetchClient, useNotification } from '@strapi/strapi/admin';
import { useLocation, useNavigate, useParams } from 'react-router-dom';

import { SUBMISSION_STATUSES } from '../../../shared/constants';
import { API, errorLines, formatDate, type FormAdmin, type SubmissionDetail, type SubmissionList } from '../api';
import { groupAnswers, neighbours } from '../lib/submission';
import { parseSearch, toSearch } from '../lib/table';
import { useT, type Translate } from '../utils/i18n';
import { Answer } from './Answers';
import { detailApi, listApi, listPath, StatusBadge, useCan, useForm, type Can } from './shared';
import { forget, invalidate, prime, useRequest } from './useRequest';

const escapeHtml = (text: string) => text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

/** A printable page of a submission (opened in a new window, printed from there). */
export function printHtml(detail: SubmissionDetail, title: string, t: Translate): string {
  const rows = detail.summary.map((row) => `<tr><th>${escapeHtml(row.label)}</th><td>${escapeHtml(row.text || '—').replace(/\n/g, '<br>')}</td></tr>`).join('');
  const notes = detail.notes.map((note) => `<li>${escapeHtml(formatDate(note.at))}, ${escapeHtml(note.author)}: ${escapeHtml(note.text)}</li>`).join('');
  return `<!doctype html><html><head><meta charset="utf-8"><title>${escapeHtml(title)}</title><style>
body{font:14px/1.5 system-ui,sans-serif;margin:32px;color:#222}h1{font-size:20px;margin:0 0 4px}p{color:#555;margin:0 0 16px}
table{border-collapse:collapse;width:100%}th,td{text-align:left;vertical-align:top;padding:6px 8px;border-bottom:1px solid #ddd}th{width:35%;font-weight:600}
</style></head><body><h1>${escapeHtml(title)}</h1><p>${escapeHtml(formatDate(detail.createdAt))} · ${escapeHtml(t(`submission.${detail.submissionStatus}`, detail.submissionStatus))} · ${escapeHtml(detail.language ?? '')} · v${detail.version} · ${escapeHtml(detail.id)}</p>
<table>${rows}</table>${notes ? `<h2>${escapeHtml(t('detail.notes', 'Notes'))}</h2><ul>${notes}</ul>` : ''}</body></html>`;
}

const assigneeName = (user: SubmissionDetail['assignee']) => (user ? [user.firstname, user.lastname].filter(Boolean).join(' ') || user.email || `#${user.id}` : '');

/** A right-hand panel, as the Content Manager's "Information" panel. */
function Panel({ title, children, testId }: { title: string; children: React.ReactNode; testId?: string }) {
  return (
    <Flex tag="aside" aria-label={title} background="neutral0" borderColor="neutral150" hasRadius padding={4} shadow="tableShadow" gap={3} direction="column" alignItems="stretch" data-testid={testId}>
      <Typography tag="h2" variant="sigma" textTransform="uppercase" textColor="neutral600">
        {title}
      </Typography>
      {children}
    </Flex>
  );
}

function Fact({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <Flex justifyContent="space-between" gap={3} alignItems="flex-start">
      <Typography variant="pi" fontWeight="bold" textColor="neutral800" style={{ whiteSpace: 'nowrap' }}>
        {label}
      </Typography>
      <Typography variant="pi" textColor="neutral600" textAlign="right" style={{ overflowWrap: 'anywhere' }}>
        {children}
      </Typography>
    </Flex>
  );
}

function Information({ detail, form, assignees, can, onUpdate }: { detail: SubmissionDetail; form: FormAdmin; assignees: Array<{ id: number; name: string }>; can: Can; onUpdate: (body: Record<string, unknown>) => Promise<boolean> }) {
  const { t } = useT();
  const assignee = detail.assignee ? String(detail.assignee.id) : 'none';
  const options = React.useMemo(() => {
    const list = assignees.map((user) => ({ value: String(user.id), label: user.name }));
    if (detail.assignee && !list.some((user) => user.value === String(detail.assignee!.id))) list.unshift({ value: String(detail.assignee.id), label: assigneeName(detail.assignee) });
    return [{ value: 'none', label: t('detail.nobody', 'Nobody') }, ...list];
  }, [assignees, detail.assignee, t]);
  return (
    <Panel title={t('detail.information', 'Information')} testId="submission-information">
      <Field.Root name="submissionStatus" width="100%">
        <Field.Label>{t('detail.status', 'Status')}</Field.Label>
        <SingleSelect disabled={!can.update} value={detail.submissionStatus} onChange={(value: string | number) => void onUpdate({ submissionStatus: String(value) })}>
          {SUBMISSION_STATUSES.map((status) => (
            <SingleSelectOption key={status} value={status}>
              {t(`submission.${status}`, status)}
            </SingleSelectOption>
          ))}
        </SingleSelect>
      </Field.Root>
      <Field.Root name="assignee" width="100%">
        <Field.Label>{t('detail.assignee', 'Assigned to')}</Field.Label>
        <Combobox
          disabled={!can.update}
          value={assignee}
          autocomplete={{ type: 'list', filter: 'contains' }}
          onChange={(value?: string) => {
            if (!value || value === assignee) return;
            void onUpdate({ assignee: value === 'none' ? null : Number(value) });
          }}
          noOptionsMessage={() => t('detail.noAssignee', 'Nobody by that name')}
        >
          {options.map((option) => (
            <ComboboxOption key={option.value} value={option.value}>
              {option.label}
            </ComboboxOption>
          ))}
        </Combobox>
      </Field.Root>
      <Divider />
      <Flex direction="column" alignItems="stretch" gap={2}>
        <Fact label={t('detail.created', 'Received')}>{formatDate(detail.createdAt)}</Fact>
        <Fact label={t('detail.updated', 'Last update')}>{formatDate(detail.updatedAt)}</Fact>
        <Fact label={t('filters.version', 'Version')}>{detail.version === form.version ? `v${detail.version}` : t('detail.olderVersion', 'v{n} (current: v{current})', { n: detail.version, current: form.version })}</Fact>
        <Fact label={t('filters.language', 'Language')}>{detail.language?.toUpperCase() ?? '-'}</Fact>
        {detail.sourcePage && <Fact label={t('detail.source', 'Sent from')}>{detail.sourcePage}</Fact>}
        {detail.email && <Fact label={t('column.email', 'Email')}>{detail.email}</Fact>}
        {detail.user && <Fact label={t('detail.account', 'Account')}>{detail.user.email || detail.user.username}</Fact>}
        {detail.spamReason && <Fact label={t('submission.spam', 'Spam')}>{detail.spamReason}</Fact>}
        <Fact label="ID">{detail.id}</Fact>
      </Flex>
    </Panel>
  );
}

function Notes({ detail, can, onUpdate }: { detail: SubmissionDetail; can: Can; onUpdate: (body: Record<string, unknown>) => Promise<boolean> }) {
  const { t } = useT();
  const [note, setNote] = React.useState('');
  const [busy, setBusy] = React.useState(false);
  return (
    <Panel title={t('detail.notes', 'Notes')}>
      {detail.notes.length === 0 && (
        <Typography variant="pi" textColor="neutral600">
          {t('detail.noNotes', 'No notes yet.')}
        </Typography>
      )}
      {detail.notes.length > 0 && (
        <Flex tag="ol" direction="column" alignItems="stretch" gap={2} margin={0} padding={0} style={{ listStyle: 'none' }}>
          {detail.notes.map((item, index) => (
            <Box tag="li" key={`${item.at}-${index}`} padding={3} background="neutral100" hasRadius>
              <Typography variant="pi" textColor="neutral600" tag="p">
                {item.author} · {formatDate(item.at)}
              </Typography>
              <Typography variant="omega" textColor="neutral800" tag="p" style={{ whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>
                {item.text}
              </Typography>
            </Box>
          ))}
        </Flex>
      )}
      {can.update && (
        <form
          onSubmit={async (event) => {
            event.preventDefault();
            if (!note.trim()) return;
            setBusy(true);
            if (await onUpdate({ note })) setNote('');
            setBusy(false);
          }}
        >
          <Flex direction="column" alignItems="stretch" gap={2}>
            <Field.Root name="note" hint={t('detail.noteHint', 'Seen by staff only.')}>
              <Field.Label>{t('detail.addNoteLabel', 'New note (staff only)')}</Field.Label>
              <Textarea value={note} onChange={(event: React.ChangeEvent<HTMLTextAreaElement>) => setNote(event.target.value)} />
              <Field.Hint />
            </Field.Root>
            <Button type="submit" variant="secondary" fullWidth disabled={!note.trim()} loading={busy}>
              {t('detail.addNote', 'Add the note')}
            </Button>
          </Flex>
        </form>
      )}
    </Panel>
  );
}

function Answers({ detail, formId, fallback }: { detail: SubmissionDetail; formId: string; fallback: FormAdmin['definition'] }) {
  const { t, locale } = useT();
  // The definition of the version that took the answers (steps and sections), cached for good: versions never change.
  const version = useRequest<{ data: { definition: FormAdmin['definition'] } }>(`${API}/forms/${formId}/versions/${detail.version}`, { fresh: Infinity });
  const definition = version.data?.data.definition ?? (version.error ? fallback : null);
  const groups = React.useMemo(() => (definition || version.error ? groupAnswers(detail.summary, definition, detail.language ?? locale) : null), [definition, version.error, detail.summary, detail.language, locale]);
  if (detail.summary.length === 0)
    return (
      <Box background="neutral0" hasRadius shadow="tableShadow" padding={7}>
        <Typography textColor="neutral600">{t('detail.noAnswers', 'No answers.')}</Typography>
      </Box>
    );
  if (!groups)
    return (
      <Flex justifyContent="center" padding={8}>
        <Loader small>{t('common.loading', 'Loading…')}</Loader>
      </Flex>
    );
  return (
    <Flex direction="column" alignItems="stretch" gap={4}>
      {groups.map((group, index) => {
        // A step's title heads its first card only.
        const step = group.step && group.step !== groups[index - 1]?.step ? group.step : '';
        return (
        <Box key={group.key} tag="section" background="neutral0" hasRadius shadow="tableShadow" borderColor="neutral150" paddingTop={6} paddingBottom={6} paddingLeft={7} paddingRight={7}>
          {(step || group.section) && (
            <Box paddingBottom={4}>
              {step && (
                <Typography tag="h2" variant={group.section ? 'sigma' : 'delta'} textColor={group.section ? 'neutral600' : 'neutral800'} textTransform={group.section ? 'uppercase' : undefined}>
                  {step}
                </Typography>
              )}
              {group.section && (
                <Typography tag={step ? 'h3' : 'h2'} variant="delta" textColor="neutral800">
                  {group.section}
                </Typography>
              )}
            </Box>
          )}
          <Flex tag="dl" direction="column" alignItems="stretch" gap={5} margin={0}>
            {group.rows.map((row) => (
              <Flex key={row.path} direction="column" alignItems="stretch" gap={1}>
                <Typography tag="dt" variant="pi" fontWeight="bold" textColor="neutral800">
                  {row.label}
                </Typography>
                <Box tag="dd" margin={0}>
                  <Answer row={row} detail={detail} />
                </Box>
              </Flex>
            ))}
          </Flex>
        </Box>
        );
      })}
    </Flex>
  );
}

const editing = (target: EventTarget | null) => {
  const element = target as HTMLElement | null;
  return Boolean(element?.closest('input, textarea, select, [contenteditable="true"], [role="listbox"], [role="combobox"], [role="dialog"], [role="menu"]'));
};

export default function Detail() {
  const { id = '', submissionId = '' } = useParams();
  const { search } = useLocation();
  const navigate = useNavigate();
  const { t } = useT();
  const can = useCan();
  const { get, put, del } = useFetchClient();
  const { toggleNotification } = useNotification();
  const { form, assignees } = useForm(id);
  const { data, error, loading } = useRequest<{ data: SubmissionDetail }>(detailApi(submissionId), { fresh: 5_000 });
  const detail = data?.data;
  const [confirmDelete, setConfirmDelete] = React.useState(false);

  // The table this submission was opened from: its query is the page's (previous / next walk it).
  const query = React.useMemo(() => parseSearch(search), [search]);
  const listUrl = `${listApi(id)}${toSearch(query)}`;
  const list = useRequest<SubmissionList>(listUrl, { fresh: 60_000 });
  const back = `${listPath(id)}${search}`;

  // Opening a new submission marks it read on the server: the cached tables showing it as new are stale.
  const opened = React.useRef<string | null>(null);
  React.useEffect(() => {
    if (!detail || opened.current === detail.id || !list.data) return;
    opened.current = detail.id;
    const row = list.data.data.find((item) => item.id === detail.id);
    if (!row || row.submissionStatus !== detail.submissionStatus) {
      invalidate(listApi(id));
      invalidate(`${API}/forms/${id}/stats`);
    }
  }, [detail, list.data, id]);

  const ids = React.useMemo(() => list.data?.data.map((row) => row.id) ?? [], [list.data]);
  const page = list.data?.meta.pagination.page ?? 1;
  const around = neighbours(ids, submissionId, page, list.data?.meta.pagination.pageCount ?? 1);

  const go = React.useCallback(
    async (target: { page: number; index: number } | null) => {
      if (!target) return;
      let rows = ids;
      const nextQuery = { ...query, page: String(target.page) };
      if (target.page !== page) {
        try {
          const url = `${listApi(id)}${toSearch(nextQuery)}`;
          const { data: other } = await get<SubmissionList>(url);
          prime(url, other);
          rows = other.data.map((row) => row.id);
        } catch (failure) {
          toggleNotification({ type: 'danger', message: errorLines(failure).join(' · ') });
          return;
        }
      }
      const next = rows[target.index < 0 ? rows.length - 1 : target.index];
      if (next) navigate(`${listPath(id)}/${next}?${toSearch(nextQuery)}`, { replace: true });
    },
    [ids, query, page, id, get, navigate, toggleNotification],
  );

  // Keyboard: J / Alt+→ next, K / Alt+← previous, Escape back to the table.
  const keys = React.useRef({ previous: () => {}, next: () => {}, back: () => {} });
  keys.current = { previous: () => void go(around.previous), next: () => void go(around.next), back: () => navigate(back) };
  React.useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.metaKey || event.ctrlKey || editing(event.target)) return;
      if ((event.key === 'j' && !event.altKey) || (event.altKey && event.key === 'ArrowRight')) keys.current.next();
      else if ((event.key === 'k' && !event.altKey) || (event.altKey && event.key === 'ArrowLeft')) keys.current.previous();
      else if (event.key === 'Escape') keys.current.back();
      else return;
      event.preventDefault();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const onUpdate = React.useCallback(
    async (body: Record<string, unknown>) => {
      try {
        const { data: updated } = await put<{ data: SubmissionDetail }>(detailApi(submissionId), body);
        prime(detailApi(submissionId), updated);
        invalidate(listApi(id));
        invalidate(`${API}/forms/${id}/stats`);
        return true;
      } catch (failure) {
        toggleNotification({ type: 'danger', message: errorLines(failure).join(' · ') });
        return false;
      }
    },
    [put, submissionId, id, toggleNotification],
  );

  async function remove() {
    try {
      await del(detailApi(submissionId));
      toggleNotification({ type: 'success', message: t('detail.deleted', 'Submission deleted') });
      forget(detailApi(submissionId));
      invalidate(listApi(id));
      invalidate(`${API}/forms/${id}/stats`);
      if (around.next) await go(around.next);
      else if (around.previous) await go(around.previous);
      else navigate(back, { replace: true });
    } catch (failure) {
      toggleNotification({ type: 'danger', message: errorLines(failure).join(' · ') });
    }
  }

  const print = () => {
    if (!detail || !form) return;
    const view = window.open('', '_blank', 'width=800,height=900');
    if (!view) return;
    view.document.open();
    view.document.write(printHtml(detail, `${form.name} · ${formatDate(detail.createdAt)}`, t));
    view.document.close();
    view.focus();
    view.print();
  };

  if (error && !detail) {
    return (
      <Page.Main>
        <Layouts.Header title={t('detail.title', 'Submission')} navigationAction={<BackButton fallback={back} />} />
        <Layouts.Content>
          <Box background="neutral0" hasRadius shadow="tableShadow" padding={7} data-testid="submission-detail">
            <Typography textColor="danger600">{t('detail.failed', 'This submission could not be loaded (deleted, or not yours to see).')}</Typography>
          </Box>
        </Layouts.Content>
      </Page.Main>
    );
  }
  if (!detail || !form) return <Page.Loading />;

  const position = ids.indexOf(submissionId);
  const pagination = list.data?.meta.pagination;
  const subtitle = [form.name, position >= 0 && pagination ? t('detail.position', '{n} of {total}', { n: (pagination.page - 1) * pagination.pageSize + position + 1, total: pagination.total }) : ''].filter(Boolean).join(' · ');

  return (
    <Page.Main aria-busy={loading}>
      <Page.Title>{`${t('detail.title', 'Submission')} · ${form.name}`}</Page.Title>
      <Layouts.Header
        title={formatDate(detail.createdAt)}
        subtitle={subtitle}
        secondaryAction={
          <Box>
            <StatusBadge status={detail.submissionStatus} />
          </Box>
        }
        navigationAction={<BackButton fallback={back} />}
        primaryAction={
          <Flex gap={2}>
            <IconButton label={t('detail.previous', 'Previous submission (K)')} disabled={!around.previous} onClick={() => void go(around.previous)} data-testid="submission-previous">
              <ChevronLeft />
            </IconButton>
            <IconButton label={t('detail.next', 'Next submission (J)')} disabled={!around.next} onClick={() => void go(around.next)} data-testid="submission-next">
              <ChevronRight />
            </IconButton>
            <Button variant="tertiary" onClick={print}>
              {t('detail.print', 'Print')}
            </Button>
            {can.delete && (
              <Menu.Root>
                <Menu.Trigger tag={IconButton} icon={<More />} label={t('detail.more', 'More actions')} variant="tertiary" />
                <Menu.Content popoverPlacement="bottom-end">
                  <Menu.Item variant="danger" startIcon={<Trash />} onSelect={() => setConfirmDelete(true)}>
                    {t('detail.delete', 'Delete')}
                  </Menu.Item>
                </Menu.Content>
              </Menu.Root>
            )}
          </Flex>
        }
      />
      <Layouts.Content>
        <Grid.Root gap={4} data-testid="submission-detail">
          <Grid.Item col={9} s={12} direction="column" alignItems="stretch">
            <Answers detail={detail} formId={id} fallback={form.definition} />
          </Grid.Item>
          <Grid.Item col={3} s={12} direction="column" alignItems="stretch">
            <Flex direction="column" alignItems="stretch" gap={2}>
              <Information detail={detail} form={form} assignees={assignees} can={can} onUpdate={onUpdate} />
              <Notes detail={detail} can={can} onUpdate={onUpdate} />
            </Flex>
          </Grid.Item>
        </Grid.Root>
      </Layouts.Content>
      <Dialog.Root open={confirmDelete} onOpenChange={setConfirmDelete}>
        <ConfirmDialog onConfirm={remove}>{t('detail.deleteConfirm', 'Delete this submission and its files for good?')}</ConfirmDialog>
      </Dialog.Root>
    </Page.Main>
  );
}
