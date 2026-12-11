/**
 * The forms list: title and slug, status, access, opening dates,
 * submissions (count, capacity, last one), with search and filters; edit,
 * duplicate, share and delete per form, and a new form for managers.
 */
import * as React from 'react';

import { Badge, Box, Button, Dialog, EmptyStateLayout, Field, Flex, IconButton, SingleSelect, SingleSelectOption, Table, Tbody, Td, TextInput, Th, Thead, Tr, Typography, VisuallyHidden } from '@strapi/design-system';
import { Duplicate, Link as LinkIcon, Pencil, Plus, Trash } from '@strapi/icons';
import { Layouts, Page, useFetchClient, useNotification, useRBAC } from '@strapi/strapi/admin';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';

import { createDefinition, translate } from '@cms/forms';

import { ACTIONS, PLUGIN_ID } from '../../../shared/constants';
import { API, errorLines, formatDate, type FormListItem } from '../api';
import { useT } from '../utils/i18n';

const STATUS_VARIANT = { draft: 'neutral', published: 'success', closed: 'secondary' } as const;
const AVAILABILITY_VARIANT = { open: 'success', scheduled: 'warning', closed: 'secondary', full: 'danger' } as const;
const HOME = `/plugins/${PLUGIN_ID}`;

export const slugify = (name: string) =>
  name
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 100);

/** Forms matching the search (name, title, slug) and the status / access filters. */
export function filterForms(forms: FormListItem[], { q, status, access }: { q?: string | null; status?: string | null; access?: string | null }): FormListItem[] {
  const words = (q ?? '').toLowerCase().split(/\s+/).filter(Boolean);
  return forms.filter((form) => {
    if (status && form.formStatus !== status) return false;
    if (access && form.access !== access) return false;
    if (!words.length) return true;
    const title = form.title ? (typeof form.title === 'string' ? form.title : Object.values(form.title).join(' ')) : '';
    const text = `${form.name} ${form.slug} ${title}`.toLowerCase();
    return words.every((word) => text.includes(word));
  });
}

export const FormsPage = () => {
  const { t, locale } = useT();
  const { get, post, del } = useFetchClient();
  const navigate = useNavigate();
  const { toggleNotification } = useNotification();
  const { allowedActions } = useRBAC({ manage: [{ action: ACTIONS.manage, subject: null }], read: [{ action: ACTIONS.read, subject: null }] });
  const canManage = allowedActions.canManage;
  const [forms, setForms] = React.useState<FormListItem[] | null>(null);
  const [error, setError] = React.useState(false);
  const [name, setName] = React.useState('');
  const [creating, setCreating] = React.useState(false);
  const [removing, setRemoving] = React.useState<FormListItem | null>(null);
  const [reload, setReload] = React.useState(0);
  const [params, setParams] = useSearchParams();
  const q = params.get('q') ?? '';
  const status = params.get('status');
  const access = params.get('access');
  const setParam = (key: string, value: string | null) =>
    setParams(
      (current) => {
        if (value) current.set(key, value);
        else current.delete(key);
        return current;
      },
      { replace: true },
    );

  React.useEffect(() => {
    get<{ data: FormListItem[] }>(`${API}/forms`)
      .then(({ data }) => setForms(data.data))
      .catch(() => setError(true));
  }, [get, reload]);

  const shown = React.useMemo(() => filterForms(forms ?? [], { q, status, access }), [forms, q, status, access]);

  async function create() {
    const slug = slugify(name);
    if (!slug) return;
    setCreating(true);
    try {
      const { data } = await post<{ data: { id: number } }>(`${API}/forms`, { name: name.trim(), slug, definition: createDefinition({ locales: ['en', 'fr'], defaultLocale: 'en' }) });
      navigate(`${HOME}/forms/${data.data.id}`);
    } catch (failure) {
      toggleNotification({ type: 'danger', message: errorLines(failure).join(' · ') });
    } finally {
      setCreating(false);
    }
  }

  async function duplicate(form: FormListItem) {
    try {
      const { data } = await post<{ data: { id: number; name: string } }>(`${API}/forms/${form.id}/duplicate`);
      toggleNotification({ type: 'success', message: t('settings.duplicated', 'Copy created: {name}', { name: data.data.name }) });
      setReload((n) => n + 1);
    } catch (failure) {
      toggleNotification({ type: 'danger', message: errorLines(failure).join(' · ') });
    }
  }

  async function remove(form: FormListItem) {
    try {
      await del(`${API}/forms/${form.id}`);
      toggleNotification({ type: 'success', message: t('list.deleted', '“{name}” deleted', { name: form.name }) });
      setReload((n) => n + 1);
    } catch (failure) {
      toggleNotification({ type: 'danger', message: errorLines(failure).join(' · ') });
    }
  }

  if (error) return <Page.Error />;
  if (!forms) return <Page.Loading />;

  const accessLabel = (mode: FormListItem['access']) => ({ public: t('access.public', 'Public'), 'signed-in': t('access.signedIn', 'Signed-in'), unlisted: t('access.unlisted', 'Unlisted') })[mode];

  return (
    <Page.Main>
      <Page.Title>{t('menu', 'Forms')}</Page.Title>
      <Layouts.Header title={t('menu', 'Forms')} subtitle={t('list.count', '{n} form(s)', { n: forms.length })} />
      <Layouts.Content>
        {canManage && (
          <Box paddingBottom={4}>
            <form
              onSubmit={(event) => {
                event.preventDefault();
                void create();
              }}
            >
              {/* The address hint sits under the row, so the button lines up with the input. */}
              <Flex gap={2} alignItems="flex-end">
                <Field.Root name="new-form" width="320px">
                  <Field.Label>{t('list.new', 'New form')}</Field.Label>
                  <TextInput
                    placeholder={t('list.newPlaceholder', 'Name, e.g. Volunteer sign-up')}
                    value={name}
                    onChange={(event: React.ChangeEvent<HTMLInputElement>) => setName(event.target.value)}
                    aria-describedby={name.trim() ? 'new-form-address' : undefined}
                    data-testid="new-form-name"
                  />
                </Field.Root>
                <Button size="L" type="submit" startIcon={<Plus />} loading={creating} disabled={!slugify(name)} data-testid="new-form-create">
                  {t('list.create', 'Create')}
                </Button>
              </Flex>
              {name.trim() && (
                <Box paddingTop={1}>
                  <Typography id="new-form-address" variant="pi" textColor="neutral600">
                    {t('list.slugPreview', 'Address: /forms/{slug}', { slug: slugify(name) || '…' })}
                  </Typography>
                </Box>
              )}
            </form>
          </Box>
        )}
        <Flex gap={2} paddingBottom={4} alignItems="flex-end" wrap="wrap" role="search">
          <Field.Root name="q" width="280px">
            <Field.Label>{t('list.search', 'Search')}</Field.Label>
            <TextInput value={q} placeholder={t('list.searchPlaceholder', 'Name, title or slug')} onChange={(event: React.ChangeEvent<HTMLInputElement>) => setParam('q', event.target.value || null)} />
          </Field.Root>
          <Field.Root name="status" width="200px">
            <Field.Label>{t('list.status', 'Status')}</Field.Label>
            <SingleSelect value={status ?? ''} onChange={(value: string | number) => setParam('status', String(value) || null)}>
              <SingleSelectOption value="">{t('list.all', 'All')}</SingleSelectOption>
              <SingleSelectOption value="draft">{t('status.draft', 'Draft')}</SingleSelectOption>
              <SingleSelectOption value="published">{t('status.published', 'Published')}</SingleSelectOption>
              <SingleSelectOption value="closed">{t('status.closed', 'Closed')}</SingleSelectOption>
            </SingleSelect>
          </Field.Root>
          <Field.Root name="access" width="200px">
            <Field.Label>{t('list.access', 'Access')}</Field.Label>
            <SingleSelect value={access ?? ''} onChange={(value: string | number) => setParam('access', String(value) || null)}>
              <SingleSelectOption value="">{t('list.all', 'All')}</SingleSelectOption>
              <SingleSelectOption value="public">{accessLabel('public')}</SingleSelectOption>
              <SingleSelectOption value="signed-in">{accessLabel('signed-in')}</SingleSelectOption>
              <SingleSelectOption value="unlisted">{accessLabel('unlisted')}</SingleSelectOption>
            </SingleSelect>
          </Field.Root>
          {(q || status || access) && (
            <Button variant="tertiary" onClick={() => setParams(new URLSearchParams(), { replace: true })}>
              {t('list.clear', 'Clear filters')}
            </Button>
          )}
        </Flex>
        {shown.length === 0 ? (
          <EmptyStateLayout content={forms.length ? t('list.noMatch', 'No form matches.') : t('list.empty', 'No forms yet.')} />
        ) : (
          <Table colCount={7} rowCount={shown.length + 1} data-testid="forms-table">
            <Thead>
              <Tr>
                <Th><Typography variant="sigma">{t('list.form', 'Form')}</Typography></Th>
                <Th><Typography variant="sigma">{t('list.status', 'Status')}</Typography></Th>
                <Th><Typography variant="sigma">{t('list.access', 'Access')}</Typography></Th>
                <Th><Typography variant="sigma">{t('list.dates', 'Open / close')}</Typography></Th>
                <Th><Typography variant="sigma">{t('list.submissions', 'Submissions')}</Typography></Th>
                <Th><Typography variant="sigma">{t('list.last', 'Last submission')}</Typography></Th>
                <Th><VisuallyHidden>{t('list.actions', 'Actions')}</VisuallyHidden></Th>
              </Tr>
            </Thead>
            <Tbody>
              {shown.map((form) => {
                const title = translate(form.title ?? '', locale, 'en');
                return (
                  <Tr key={form.id} data-testid={`form-row-${form.slug}`}>
                    <Td>
                      <Flex direction="column" alignItems="flex-start">
                        <Typography tag={Link} to={`${HOME}/forms/${form.id}`} textColor="primary600" fontWeight="semiBold">
                          {title || form.name}
                        </Typography>
                        <Typography variant="pi" textColor="neutral600">
                          {title && title !== form.name ? `${form.name} · ` : ''}/forms/{form.slug}
                        </Typography>
                      </Flex>
                    </Td>
                    <Td>
                      <Flex gap={1} wrap="wrap">
                        <Badge variant={STATUS_VARIANT[form.formStatus]}>{t(`status.${form.formStatus}`, form.formStatus)}</Badge>
                        {form.formStatus === 'published' && form.availability !== 'open' && <Badge variant={AVAILABILITY_VARIANT[form.availability]}>{t(`availability.${form.availability}`, form.availability)}</Badge>}
                        {form.version > 0 && <Badge>v{form.version}</Badge>}
                        {form.hasChanges && form.version > 0 && <Badge variant="warning">{t('list.changes', 'unpublished changes')}</Badge>}
                      </Flex>
                    </Td>
                    <Td><Typography>{accessLabel(form.access)}</Typography></Td>
                    <Td>
                      <Typography variant="pi">
                        {form.opensAt || form.closesAt ? `${formatDate(form.opensAt)} → ${formatDate(form.closesAt)}` : t('list.always', 'Always')}
                      </Typography>
                    </Td>
                    <Td>
                      <Typography tag={Link} to={`${HOME}/forms/${form.id}/submissions`} textColor="primary600" aria-label={t('list.seeSubmissions', 'Submissions of {name}', { name: form.name })}>
                        {form.submissionCount}
                        {form.maxSubmissions ? ` / ${form.maxSubmissions}` : ''}
                      </Typography>
                    </Td>
                    <Td><Typography variant="pi">{formatDate(form.lastSubmissionAt)}</Typography></Td>
                    <Td>
                      <Flex gap={1} justifyContent="flex-end">
                        <IconButton tag={Link} to={`${HOME}/forms/${form.id}`} label={t('list.edit', 'Edit {name}', { name: form.name })} variant="ghost"><Pencil /></IconButton>
                        <IconButton tag={Link} to={`${HOME}/forms/${form.id}?tab=share`} label={t('list.share', 'Share {name}', { name: form.name })} variant="ghost"><LinkIcon /></IconButton>
                        {canManage && <IconButton label={t('list.duplicate', 'Duplicate {name}', { name: form.name })} variant="ghost" onClick={() => void duplicate(form)}><Duplicate /></IconButton>}
                        {canManage && <IconButton label={t('list.delete', 'Delete {name}', { name: form.name })} variant="ghost" onClick={() => setRemoving(form)}><Trash /></IconButton>}
                      </Flex>
                    </Td>
                  </Tr>
                );
              })}
            </Tbody>
          </Table>
        )}
        <Dialog.Root open={Boolean(removing)} onOpenChange={(open: boolean) => !open && setRemoving(null)}>
          <Dialog.Content>
            <Dialog.Header>{t('settings.deleteTitle', 'Delete “{name}”?', { name: removing?.name ?? '' })}</Dialog.Header>
            <Dialog.Body>
              <Typography>{t('settings.deleteBody', 'The form, its versions, its {n} submission(s) and their files are deleted for good.', { n: removing?.submissionCount ?? 0 })}</Typography>
            </Dialog.Body>
            <Dialog.Footer>
              <Dialog.Cancel>
                <Button variant="tertiary">{t('common.cancel', 'Cancel')}</Button>
              </Dialog.Cancel>
              <Dialog.Action>
                <Button variant="danger" onClick={() => removing && void remove(removing)}>{t('settings.deleteConfirm', 'Delete')}</Button>
              </Dialog.Action>
            </Dialog.Footer>
          </Dialog.Content>
        </Dialog.Root>
      </Layouts.Content>
    </Page.Main>
  );
};
