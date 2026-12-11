/**
 * One submission in a side drawer (the page /forms/:id/submissions/:documentId,
 * linked from the staff emails): every answer shown for its type (files
 * downloadable, signatures and photos previewed, matrix as a table,
 * ranking as an ordered list, map pin with a map link), status, assignee,
 * internal notes, a print view, delete. Buttons follow the user's
 * permissions.
 */
import * as React from 'react';

import { Badge, Box, Button, Divider, Field, Flex, IconButton, SingleSelect, SingleSelectOption, Textarea, Typography } from '@strapi/design-system';
import { Cross, Download, Trash } from '@strapi/icons';
import { useFetchClient, useNotification } from '@strapi/strapi/admin';

import { SUBMISSION_STATUSES } from '../../../shared/constants';
import { API, errorLines, formatDate, saveBlob, type Assignee, type SubmissionDetail } from '../api';
import { useT, type Translate } from '../utils/i18n';

type FileInfo = SubmissionDetail['files'][number];

const escapeHtml = (text: string) => text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

/** A printable page of a submission (opened in a new window, printed from there). */
export function printHtml(detail: SubmissionDetail, title: string, t: Translate): string {
  const rows = detail.summary
    .map((row) => `<tr><th>${escapeHtml(row.label)}</th><td>${escapeHtml(row.text || '—').replace(/\n/g, '<br>')}</td></tr>`)
    .join('');
  const notes = detail.notes.map((note) => `<li>${escapeHtml(formatDate(note.at))}, ${escapeHtml(note.author)}: ${escapeHtml(note.text)}</li>`).join('');
  return `<!doctype html><html><head><meta charset="utf-8"><title>${escapeHtml(title)}</title><style>
body{font:14px/1.5 system-ui,sans-serif;margin:32px;color:#222}h1{font-size:20px;margin:0 0 4px}p{color:#555;margin:0 0 16px}
table{border-collapse:collapse;width:100%}th,td{text-align:left;vertical-align:top;padding:6px 8px;border-bottom:1px solid #ddd}th{width:35%;font-weight:600}
</style></head><body><h1>${escapeHtml(title)}</h1><p>${escapeHtml(formatDate(detail.createdAt))} · ${escapeHtml(t(`submission.${detail.submissionStatus}`, detail.submissionStatus))} · ${escapeHtml(detail.language ?? '')} · v${detail.version} · ${escapeHtml(detail.id)}</p>
<table>${rows}</table>${notes ? `<h2>${escapeHtml(t('detail.notes', 'Notes'))}</h2><ul>${notes}</ul>` : ''}</body></html>`;
}

/** A file read through the authenticated admin route, as an object URL (image previews). */
function useFileUrl(file: FileInfo | undefined, enabled: boolean) {
  const { get } = useFetchClient();
  const [url, setUrl] = React.useState<string | null>(null);
  React.useEffect(() => {
    if (!file || !enabled) return;
    let current: string | null = null;
    let live = true;
    get<Blob>(`${API}/files/${file.ref}`, { responseType: 'blob' })
      .then(({ data }) => {
        if (!live) return;
        current = URL.createObjectURL(data);
        setUrl(current);
      })
      .catch(() => undefined);
    return () => {
      live = false;
      if (current) URL.revokeObjectURL(current);
    };
  }, [file, enabled, get]);
  return url;
}

function ImagePreview({ file, alt }: { file: FileInfo; alt: string }) {
  const url = useFileUrl(file, file.type.startsWith('image/') && file.type !== 'image/svg+xml');
  return url ? <img src={url} alt={alt} style={{ maxWidth: '100%', maxHeight: 200, border: '1px solid #dcdce4', borderRadius: 4, background: '#fff' }} /> : null;
}

function Answer({ row, detail, onDownload }: { row: SubmissionDetail['summary'][number]; detail: SubmissionDetail; onDownload: (file: FileInfo) => void }) {
  const { t } = useT();
  const value = row.path.split('.').reduce<unknown>((at, key) => (at && typeof at === 'object' ? (at as Record<string, unknown>)[key] : undefined), detail.answers);
  const files = detail.files.filter((file) => file.field === row.path || file.field.startsWith(`${row.path}.`));
  switch (row.type) {
    case 'file':
    case 'imageCapture':
    case 'signature':
      return (
        <Flex direction="column" alignItems="flex-start" gap={2}>
          {files.length === 0 && <Typography>{row.text || '—'}</Typography>}
          {files.map((file) => (
            <Flex key={file.ref} direction="column" alignItems="flex-start" gap={1}>
              {(row.type === 'signature' || row.type === 'imageCapture') && <ImagePreview file={file} alt={row.type === 'signature' ? t('detail.signature', 'Signature') : file.name} />}
              <Button variant="tertiary" size="S" startIcon={<Download />} onClick={() => onDownload(file)}>
                {file.name} ({Math.max(1, Math.ceil(file.size / 1024))} KB)
              </Button>
            </Flex>
          ))}
        </Flex>
      );
    case 'matrix':
      return (
        <Box tag="table" style={{ borderCollapse: 'collapse' }}>
          <tbody>
            {(row.text ? row.text.split('; ') : []).map((line) => {
              const [label, ...rest] = line.split(': ');
              return (
                <tr key={line}>
                  <th style={{ textAlign: 'left', paddingRight: 12, fontWeight: 600 }}><Typography variant="pi">{label}</Typography></th>
                  <td><Typography variant="pi">{rest.join(': ')}</Typography></td>
                </tr>
              );
            })}
          </tbody>
        </Box>
      );
    case 'ranking':
      return (
        <ol style={{ margin: 0, paddingLeft: 20 }}>
          {(row.text ? row.text.split(/, (?=\d+\. )/) : []).map((item) => (
            <li key={item}><Typography>{item.replace(/^\d+\.\s*/, '')}</Typography></li>
          ))}
        </ol>
      );
    case 'mapPin': {
      const point = value as { lat?: number; lng?: number } | undefined;
      if (!point || typeof point.lat !== 'number' || typeof point.lng !== 'number') return <Typography>—</Typography>;
      const href = `https://www.openstreetmap.org/?mlat=${point.lat}&mlon=${point.lng}#map=16/${point.lat}/${point.lng}`;
      return (
        <Typography>
          {point.lat.toFixed(5)}, {point.lng.toFixed(5)} ·{' '}
          <a href={href} target="_blank" rel="noreferrer noopener">{t('detail.openMap', 'Open the map')}</a>
        </Typography>
      );
    }
    case 'color':
      return (
        <Flex gap={2}>
          <span aria-hidden style={{ display: 'inline-block', width: 16, height: 16, borderRadius: 3, border: '1px solid #ccc', background: /^#[0-9a-f]{3,8}$/i.test(String(value)) ? String(value) : 'transparent' }} />
          <Typography>{row.text}</Typography>
        </Flex>
      );
    case 'url':
      return /^https?:\/\//.test(String(value)) ? <a href={String(value)} target="_blank" rel="noreferrer noopener nofollow">{String(value)}</a> : <Typography>{row.text}</Typography>;
    case 'email':
      return <a href={`mailto:${String(value)}`}>{row.text}</a>;
    default:
      return <Typography tag="p" style={{ whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>{row.text || '—'}</Typography>;
  }
}

interface Props {
  id: string;
  formName: string;
  assignees: Assignee[];
  can: { update: boolean; delete: boolean };
  onClose: () => void;
  onChange: () => void;
}

export function Detail({ id, formName, assignees, can, onClose, onChange }: Props) {
  const { t } = useT();
  const { get, put, del } = useFetchClient();
  const { toggleNotification } = useNotification();
  const [detail, setDetail] = React.useState<SubmissionDetail | null>(null);
  const [failed, setFailed] = React.useState(false);
  const [note, setNote] = React.useState('');
  const closeRef = React.useRef<HTMLButtonElement>(null);

  React.useEffect(() => {
    setDetail(null);
    setFailed(false);
    get<{ data: SubmissionDetail }>(`${API}/submissions/${id}`)
      .then(({ data }) => {
        setDetail(data.data);
        onChange();
      })
      .catch(() => setFailed(true));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [get, id]);

  const closing = React.useRef(onClose);
  closing.current = onClose;
  React.useEffect(() => {
    closeRef.current?.focus();
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !(event.target as HTMLElement).closest('[role="listbox"], [role="dialog"][aria-modal="true"]')) closing.current();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [id]);

  async function update(body: Record<string, unknown>) {
    try {
      const { data } = await put<{ data: SubmissionDetail }>(`${API}/submissions/${id}`, body);
      setDetail(data.data);
      setNote('');
      onChange();
    } catch (failure) {
      toggleNotification({ type: 'danger', message: errorLines(failure).join(' · ') });
    }
  }

  async function download(file: FileInfo) {
    try {
      const { data } = await get<Blob>(`${API}/files/${file.ref}`, { responseType: 'blob' });
      saveBlob(data, file.name);
    } catch (failure) {
      toggleNotification({ type: 'danger', message: errorLines(failure).join(' · ') });
    }
  }

  async function remove() {
    if (!window.confirm(t('detail.deleteConfirm', 'Delete this submission and its files for good?'))) return;
    try {
      await del(`${API}/submissions/${id}`);
      toggleNotification({ type: 'success', message: t('detail.deleted', 'Submission deleted') });
      onChange();
      onClose();
    } catch (failure) {
      toggleNotification({ type: 'danger', message: errorLines(failure).join(' · ') });
    }
  }

  const print = () => {
    if (!detail) return;
    const view = window.open('', '_blank', 'width=800,height=900');
    if (!view) return;
    view.document.open();
    view.document.write(printHtml(detail, `${formName} · ${formatDate(detail.createdAt)}`, t));
    view.document.close();
    view.focus();
    view.print();
  };

  const assigneeName = (user: SubmissionDetail['assignee']) => (user ? [user.firstname, user.lastname].filter(Boolean).join(' ') || user.email || `#${user.id}` : '');

  return (
    <Box
      role="dialog"
      aria-modal="false"
      aria-label={t('detail.title', 'Submission')}
      position="fixed"
      top={0}
      right={0}
      bottom={0}
      width="min(560px, 100vw)"
      background="neutral0"
      shadow="popupShadow"
      zIndex={3}
      style={{ overflowY: 'auto' }}
      data-testid="submission-detail"
    >
      <Flex direction="column" alignItems="stretch" gap={4} padding={6}>
        <Flex justifyContent="space-between" alignItems="flex-start">
          <Box>
            <Typography variant="beta" tag="h2">{t('detail.title', 'Submission')}</Typography>
            {detail && (
              <Typography variant="pi" textColor="neutral600" tag="p">
                {formatDate(detail.createdAt)} · {detail.language?.toUpperCase() ?? '—'} · {t('detail.version', 'version {n}', { n: detail.version })}
                {detail.sourcePage ? ` · ${t('detail.from', 'from {page}', { page: detail.sourcePage })}` : ''}
              </Typography>
            )}
          </Box>
          <IconButton ref={closeRef} label={t('common.close', 'Close')} variant="ghost" onClick={onClose}>
            <Cross />
          </IconButton>
        </Flex>
        {failed && <Typography textColor="danger600">{t('detail.failed', 'This submission could not be loaded (deleted, or not yours to see).')}</Typography>}
        {!detail && !failed && <Typography>{t('common.loading', 'Loading…')}</Typography>}
        {detail && (
          <>
            <Flex gap={2} wrap="wrap">
              <Badge variant={detail.submissionStatus === 'new' ? 'secondary' : detail.submissionStatus === 'spam' ? 'danger' : 'neutral'}>{t(`submission.${detail.submissionStatus}`, detail.submissionStatus)}</Badge>
              {detail.spamReason && <Badge variant="danger">{detail.spamReason}</Badge>}
              {detail.user && <Badge>{t('detail.user', 'signed in: {name}', { name: detail.user.email || detail.user.username })}</Badge>}
            </Flex>
            <Flex tag="dl" direction="column" alignItems="stretch" gap={3} margin={0}>
              {detail.summary.length === 0 && <Typography textColor="neutral600">{t('detail.noAnswers', 'No answers.')}</Typography>}
              {detail.summary.map((row) => (
                <Box key={row.path}>
                  <Typography tag="dt" variant="sigma" textColor="neutral600">{row.label}</Typography>
                  <Box tag="dd" margin={0} paddingTop={1}>
                    <Answer row={row} detail={detail} onDownload={(file) => void download(file)} />
                  </Box>
                </Box>
              ))}
            </Flex>
            <Divider />
            <Flex gap={4} wrap="wrap" alignItems="flex-start">
              <Box flex="1 1 200px">
                <Field.Root name="submissionStatus">
                  <Field.Label>{t('detail.status', 'Status')}</Field.Label>
                  <SingleSelect disabled={!can.update} value={detail.submissionStatus} onChange={(value: string | number) => void update({ submissionStatus: String(value) })}>
                    {SUBMISSION_STATUSES.map((status) => (
                      <SingleSelectOption key={status} value={status}>{t(`submission.${status}`, status)}</SingleSelectOption>
                    ))}
                  </SingleSelect>
                </Field.Root>
              </Box>
              <Box flex="1 1 200px">
                <Field.Root name="assignee">
                  <Field.Label>{t('detail.assignee', 'Assigned to')}</Field.Label>
                  <SingleSelect disabled={!can.update} value={detail.assignee ? String(detail.assignee.id) : 'none'} onChange={(value: string | number) => void update({ assignee: value === 'none' ? null : Number(value) })}>
                    <SingleSelectOption value="none">{t('detail.nobody', 'Nobody')}</SingleSelectOption>
                    {detail.assignee && !assignees.some((user) => user.id === detail.assignee!.id) && <SingleSelectOption value={String(detail.assignee.id)}>{assigneeName(detail.assignee)}</SingleSelectOption>}
                    {assignees.map((user) => (
                      <SingleSelectOption key={user.id} value={String(user.id)}>{user.name}</SingleSelectOption>
                    ))}
                  </SingleSelect>
                </Field.Root>
              </Box>
            </Flex>
            <Box>
              <Typography variant="sigma" textColor="neutral600" tag="h3">{t('detail.notes', 'Notes')}</Typography>
              <Flex direction="column" alignItems="stretch" gap={2} paddingTop={2}>
                {detail.notes.length === 0 && <Typography variant="pi" textColor="neutral600">{t('detail.noNotes', 'No notes yet.')}</Typography>}
                {detail.notes.map((item) => (
                  <Box key={`${item.at}${item.text}`} padding={2} background="neutral100" hasRadius>
                    <Typography variant="pi" textColor="neutral600" tag="p">{formatDate(item.at)} · {item.author}</Typography>
                    <Typography tag="p" style={{ whiteSpace: 'pre-wrap' }}>{item.text}</Typography>
                  </Box>
                ))}
                {can.update && (
                  <>
                    <Field.Root name="note">
                      <Field.Label>{t('detail.addNoteLabel', 'New note (staff only)')}</Field.Label>
                      <Textarea value={note} onChange={(event: React.ChangeEvent<HTMLTextAreaElement>) => setNote(event.target.value)} />
                    </Field.Root>
                    <Box>
                      <Button variant="secondary" size="S" disabled={!note.trim()} onClick={() => void update({ note })}>{t('detail.addNote', 'Add the note')}</Button>
                    </Box>
                  </>
                )}
              </Flex>
            </Box>
            <Divider />
            <Flex gap={2} wrap="wrap">
              <Button variant="tertiary" onClick={print}>{t('detail.print', 'Print')}</Button>
              {can.delete && <Button variant="danger-light" startIcon={<Trash />} onClick={() => void remove()}>{t('detail.delete', 'Delete')}</Button>}
            </Flex>
          </>
        )}
      </Flex>
    </Box>
  );
}
