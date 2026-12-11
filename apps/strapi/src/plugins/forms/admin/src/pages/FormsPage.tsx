/**
 * The forms list, laid out like the Content Manager's list view: the header
 * with the number of forms and "Create new form" (a modal: name, then the
 * address it makes), the search and the status / access filters, a table
 * sortable on its headers (a click on a row opens the builder), row actions
 * (edit, submissions, share, duplicate, delete), and the pages.
 *
 * Search, filters, sort and page live in the query string (`_q`,
 * `filters[$and]`, `sort`, `page`, `pageSize`) like in the Content Manager,
 * and apply to the list fetched once (lib/formsList.ts), so typing in the
 * search never refetches.
 */
import * as React from 'react';

import { Badge, Box, Button, Dialog, EmptyStateLayout, Field, Flex, Grid, IconButton, Menu, Modal, SearchForm, Searchbar, Status, TextInput, Th, Typography, VisuallyHidden, type StatusVariant } from '@strapi/design-system';
import { Duplicate, Link as LinkIcon, More, Pencil, Plus, Search, Trash, Mail } from '@strapi/icons';
import { EmptyDocuments } from '@strapi/icons/symbols';
import { ConfirmDialog, Filters, Layouts, Page, Pagination, Table, useNotification, useQueryParams, useRBAC, withEncodedUserParams } from '@strapi/strapi/admin';
import { Link, useNavigate } from 'react-router-dom';

import { createDefinition, translate } from '@cms/forms';

import { ACTIONS, PLUGIN_ID } from '../../../shared/constants';
import { formatDate, type FormListItem } from '../api';
import { apiErrorLines, fieldErrors, useFormsPluginCreateMutation, useFormsPluginDeleteMutation, useFormsPluginDuplicateMutation, useFormsPluginListQuery } from '../lib/formsApi';
import { filterForms, paginate, readFilters, SLUG_PATTERN, slugify, sortForms } from '../lib/formsList';
import { useT, type Translate } from '../utils/i18n';

export { filterForms, slugify } from '../lib/formsList';

const HOME = `/plugins/${PLUGIN_ID}`;
const PERMISSIONS = [{ action: ACTIONS.manage, subject: null }, { action: ACTIONS.read, subject: null }];
const SEARCH_DELAY = 300;

const ShareModal = React.lazy(() => import('../share/ShareModal'));

interface ListQuery {
  _q?: string;
  filters?: unknown;
  sort?: string;
  page?: string;
  pageSize?: string;
  plugins?: unknown;
}

/** The status shown for a form: draft, published (with unpublished changes: modified) or closed. */
function statusOf(form: FormListItem, t: Translate): { variant: StatusVariant; label: string } {
  if (form.formStatus === 'closed') return { variant: 'neutral', label: t('status.closed', 'Closed') };
  if (form.formStatus === 'draft') return { variant: 'secondary', label: t('status.draft', 'Draft') };
  if (form.hasChanges) return { variant: 'alternative', label: t('list.modified', 'Modified') };
  return { variant: 'success', label: t('status.published', 'Published') };
}

/**
 * `nextSchedule` of the list API once scheduled publishing lands (feat/forms-schedule); absent on older servers.
 * TODO(merge): swap ScheduleBadge for the builder's components/ScheduleBadge.tsx (same `{ nextSchedule }` props).
 */
interface NextSchedule {
  action: 'publish' | 'close' | 'open';
  publishAt: string;
}
type ScheduledListItem = FormListItem & { nextSchedule?: NextSchedule | null };

const shortDate = new Intl.DateTimeFormat(undefined, { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });

function ScheduleBadge({ nextSchedule }: { nextSchedule?: NextSchedule | null }) {
  const { t } = useT();
  if (!nextSchedule?.publishAt) return null;
  const at = new Date(nextSchedule.publishAt);
  if (Number.isNaN(at.getTime())) return null;
  const action = { publish: t('list.schedulePublish', 'publish'), close: t('list.scheduleClose', 'close'), open: t('list.scheduleOpen', 'open') }[nextSchedule.action] ?? nextSchedule.action;
  return (
    <Badge variant="alternative" title={t('list.scheduledTitle', 'Scheduled to {action} on {at}', { action, at: formatDate(nextSchedule.publishAt) })}>
      {t('list.scheduled', 'Scheduled · {at}', { at: shortDate.format(at) })}
    </Badge>
  );
}

const accessLabel = (mode: FormListItem['access'], t: Translate) => ({ public: t('access.public', 'Public'), 'signed-in': t('access.signedIn', 'Signed-in'), unlisted: t('access.unlisted', 'Unlisted') })[mode];

export const FormsPage = () => {
  const { t, locale } = useT();
  const navigate = useNavigate();
  const { toggleNotification } = useNotification();
  const { allowedActions, isLoading: loadingPermissions } = useRBAC(PERMISSIONS);
  const canManage = allowedActions.canManage;
  const [{ query }] = useQueryParams<ListQuery>();
  // Cached between visits: the list shows at once and refreshes behind.
  const { data: forms, error, isLoading } = useFormsPluginListQuery(undefined, { refetchOnMountOrArgChange: true });
  const [duplicateForm] = useFormsPluginDuplicateMutation();
  const [deleteForm] = useFormsPluginDeleteMutation();
  const [creating, setCreating] = React.useState(false);
  const [removing, setRemoving] = React.useState<FormListItem | null>(null);
  const [sharing, setSharing] = React.useState<FormListItem | null>(null);

  const q = typeof query._q === 'string' ? query._q : '';
  const filtersKey = JSON.stringify(query.filters ?? null);
  const filters = React.useMemo(() => readFilters(JSON.parse(filtersKey)), [filtersKey]);
  const displayName = React.useCallback((form: FormListItem) => translate(form.title ?? '', locale, 'en') || form.name, [locale]);
  const matching = React.useMemo(() => sortForms(filterForms(forms ?? [], { q, filters }), query.sort, displayName), [forms, q, filters, query.sort, displayName]);
  const { rows, pagination } = React.useMemo(() => paginate(matching, query.page, query.pageSize), [matching, query.page, query.pageSize]);

  const headers = React.useMemo(
    () => [
      { name: 'name', label: t('list.form', 'Form'), sortable: true },
      { name: 'formStatus', label: t('list.status', 'Status'), sortable: true },
      { name: 'access', label: t('list.access', 'Access'), sortable: true },
      { name: 'opensAt', label: t('list.dates', 'Open / close'), sortable: true },
      { name: 'submissionCount', label: t('list.submissions', 'Submissions'), sortable: true },
      { name: 'lastSubmissionAt', label: t('list.last', 'Last submission'), sortable: true },
      { name: 'updatedAt', label: t('list.updated', 'Last update'), sortable: true },
    ],
    [t],
  );
  const filterOptions = React.useMemo<Filters.Filter[]>(() => {
    const operators = [
      { label: t('list.is', 'is'), value: '$eq' },
      { label: t('list.isNot', 'is not'), value: '$ne' },
    ];
    return [
      {
        name: 'formStatus',
        label: t('list.status', 'Status'),
        type: 'enumeration',
        operators,
        options: [
          { label: t('status.draft', 'Draft'), value: 'draft' },
          { label: t('status.published', 'Published'), value: 'published' },
          { label: t('status.closed', 'Closed'), value: 'closed' },
        ],
      },
      {
        name: 'access',
        label: t('list.access', 'Access'),
        type: 'enumeration',
        operators,
        options: (['public', 'signed-in', 'unlisted'] as const).map((value) => ({ label: accessLabel(value, t), value })),
      },
    ];
  }, [t]);

  const duplicate = async (form: FormListItem) => {
    try {
      const copy = await duplicateForm(form.id).unwrap();
      toggleNotification({ type: 'success', message: t('settings.duplicated', 'Copy created: {name}', { name: copy.name }) });
    } catch (failure) {
      toggleNotification({ type: 'danger', message: apiErrorLines(failure).join(' · ') });
    }
  };

  const remove = async (form: FormListItem) => {
    try {
      await deleteForm(form.id).unwrap();
      toggleNotification({ type: 'success', message: t('list.deleted', '“{name}” deleted', { name: form.name }) });
    } catch (failure) {
      toggleNotification({ type: 'danger', message: apiErrorLines(failure).join(' · ') });
    }
    setRemoving(null);
  };

  if (error) return <Page.Error />;
  if (isLoading || loadingPermissions || !forms) return <Page.Loading />;

  const createButton = (variant?: 'secondary') => (
    <Button variant={variant} startIcon={<Plus />} onClick={() => setCreating(true)} data-testid={variant ? undefined : 'new-form-open'}>
      {t('list.createNew', 'Create new form')}
    </Button>
  );

  return (
    <Page.Main>
      <Page.Title>{t('menu', 'Forms')}</Page.Title>
      <Layouts.Header
        title={t('menu', 'Forms')}
        subtitle={matching.length === 1 ? t('list.foundOne', '1 form found') : t('list.found', '{n} forms found', { n: matching.length })}
        primaryAction={canManage ? createButton() : null}
      />
      {forms.length > 0 && (
        <Filters.Root options={filterOptions}>
          <Layouts.Action
            startActions={
              <>
                <ListSearch label={t('list.searchLabel', 'Search for a form')} placeholder={t('list.searchPlaceholder', 'Name, title or slug')} />
                <Filters.Trigger />
                <Filters.List />
              </>
            }
          />
          <Filters.Popover />
        </Filters.Root>
      )}
      <Layouts.Content>
        {forms.length === 0 ? (
          <Box background="neutral0" shadow="filterShadow" hasRadius>
            <EmptyStateLayout
              hasRadius
              icon={<EmptyDocuments width="16rem" />}
              content={t('list.empty', 'No forms yet.')}
              action={canManage ? createButton('secondary') : undefined}
            />
          </Box>
        ) : (
          <Flex direction="column" alignItems="stretch" gap={4}>
            <Box data-testid="forms-table">
              <Table.Root rows={rows} headers={headers}>
                <Table.Content>
                  <Table.Head>
                    {headers.map((header) => (
                      <Table.HeaderCell key={header.name} {...header} />
                    ))}
                    <Th>
                      <VisuallyHidden>{t('list.actions', 'Actions')}</VisuallyHidden>
                    </Th>
                  </Table.Head>
                  <Table.Empty content={t('list.noMatch', 'No form matches.')} />
                  <Table.Body>
                    {rows.map((form) => (
                      <FormRow
                        key={form.id}
                        form={form}
                        title={displayName(form)}
                        canManage={canManage}
                        onOpen={() => navigate(`${HOME}/forms/${form.id}`)}
                        onShare={() => setSharing(form)}
                        onDuplicate={() => void duplicate(form)}
                        onDelete={() => setRemoving(form)}
                      />
                    ))}
                  </Table.Body>
                </Table.Content>
              </Table.Root>
            </Box>
            <Pagination.Root {...pagination} defaultPageSize={10}>
              <Pagination.PageSize />
              <Pagination.Links />
            </Pagination.Root>
          </Flex>
        )}
      </Layouts.Content>

      {canManage && <CreateFormModal open={creating} onOpenChange={setCreating} onCreated={(id) => navigate(`${HOME}/forms/${id}`)} />}

      <Dialog.Root open={Boolean(removing)} onOpenChange={(open: boolean) => !open && setRemoving(null)}>
        <ConfirmDialog title={t('settings.deleteTitle', 'Delete “{name}”?', { name: removing?.name ?? '' })} onConfirm={() => (removing ? remove(removing) : undefined)}>
          {t('settings.deleteBody', 'The form, its versions, its {n} submission(s) and their files are deleted for good.', { n: removing?.submissionCount ?? 0 })}
        </ConfirmDialog>
      </Dialog.Root>

      {sharing && (
        <React.Suspense fallback={null}>
          <ShareModal formId={sharing.id} name={displayName(sharing)} open onOpenChange={(open) => !open && setSharing(null)} />
        </React.Suspense>
      )}
    </Page.Main>
  );
};

function FormRow({
  form,
  title,
  canManage,
  onOpen,
  onShare,
  onDuplicate,
  onDelete,
}: {
  form: FormListItem;
  title: string;
  canManage: boolean;
  onOpen: () => void;
  onShare: () => void;
  onDuplicate: () => void;
  onDelete: () => void;
}) {
  const { t } = useT();
  const navigate = useNavigate();
  const status = statusOf(form, t);
  const stop = (event: React.SyntheticEvent) => event.stopPropagation();
  return (
    <Table.Row cursor="pointer" onClick={onOpen} data-testid={`form-row-${form.slug}`}>
      <Table.Cell>
        <Flex direction="column" alignItems="flex-start" maxWidth="30rem">
          <Typography tag={Link} to={`${HOME}/forms/${form.id}`} onClick={stop} textColor="neutral800" fontWeight="semiBold" ellipsis maxWidth="100%">
            {title}
          </Typography>
          <Typography variant="pi" textColor="neutral600" ellipsis maxWidth="100%">
            {title !== form.name ? `${form.name} · ` : ''}/forms/{form.slug}
          </Typography>
        </Flex>
      </Table.Cell>
      <Table.Cell>
        <Flex gap={1} wrap="wrap">
          <Status variant={status.variant} size="S" maxWidth="min-content">
            <Typography tag="span" variant="omega" fontWeight="bold">
              {status.label}
            </Typography>
          </Status>
          {form.formStatus === 'published' && form.availability !== 'open' && <Badge>{t(`availability.${form.availability}`, form.availability)}</Badge>}
          <ScheduleBadge nextSchedule={(form as ScheduledListItem).nextSchedule} />
        </Flex>
      </Table.Cell>
      <Table.Cell>
        <Badge variant={form.access === 'public' ? 'neutral' : 'secondary'}>{accessLabel(form.access, t)}</Badge>
      </Table.Cell>
      <Table.Cell>
        {form.opensAt || form.closesAt ? (
          <Flex direction="column" alignItems="flex-start">
            <Typography variant="pi" textColor="neutral800">{formatDate(form.opensAt)}</Typography>
            <Typography variant="pi" textColor="neutral600">→ {formatDate(form.closesAt)}</Typography>
          </Flex>
        ) : (
          <Typography textColor="neutral800">{t('list.always', 'Always')}</Typography>
        )}
      </Table.Cell>
      <Table.Cell>
        <Typography tag={Link} to={`${HOME}/forms/${form.id}/submissions`} onClick={stop} textColor="primary600" aria-label={t('list.seeSubmissions', 'Submissions of {name}', { name: form.name })}>
          {form.submissionCount}
          {form.maxSubmissions ? ` / ${form.maxSubmissions}` : ''}
        </Typography>
      </Table.Cell>
      <Table.Cell>
        <Typography textColor="neutral800">{formatDate(form.lastSubmissionAt)}</Typography>
      </Table.Cell>
      <Table.Cell>
        <Typography textColor="neutral800">{formatDate(form.updatedAt)}</Typography>
      </Table.Cell>
      <Table.Cell onClick={stop}>
        <Flex justifyContent="flex-end">
          <Menu.Root>
            <Menu.Trigger tag={IconButton} icon={<More />} variant="ghost" label={t('list.rowActions', 'Actions for {name}', { name: form.name })} />
            <Menu.Content popoverPlacement="bottom-end">
              <Menu.Item startIcon={<Pencil />} onSelect={onOpen}>{t('list.editItem', 'Edit')}</Menu.Item>
              <Menu.Item startIcon={<Mail />} onSelect={() => navigate(`${HOME}/forms/${form.id}/submissions`)}>{t('list.submissions', 'Submissions')}</Menu.Item>
              <Menu.Item startIcon={<LinkIcon />} onSelect={onShare}>{t('list.shareItem', 'Share')}</Menu.Item>
              {canManage && <Menu.Item startIcon={<Duplicate />} onSelect={onDuplicate}>{t('list.duplicateItem', 'Duplicate')}</Menu.Item>}
              {canManage && (
                <>
                  <Menu.Separator />
                  <Menu.Item startIcon={<Trash />} variant="danger" onSelect={onDelete}>{t('list.deleteItem', 'Delete')}</Menu.Item>
                </>
              )}
            </Menu.Content>
          </Menu.Root>
        </Flex>
      </Table.Cell>
    </Table.Row>
  );
}

/**
 * The Content Manager's search (an icon that opens a search bar), applied as
 * you type: the query string follows once typing pauses.
 */
function ListSearch({ label, placeholder }: { label: string; placeholder: string }) {
  const { t } = useT();
  const [{ query }, setQuery] = useQueryParams<ListQuery>();
  const current = typeof query._q === 'string' ? query._q : '';
  const [value, setValue] = React.useState(current);
  const [open, setOpen] = React.useState(Boolean(current));
  const input = React.useRef<HTMLInputElement>(null);
  const latest = React.useRef({ query, setQuery });
  latest.current = { query, setQuery };

  const apply = React.useCallback((next: string) => {
    const { query: now, setQuery: set } = latest.current;
    if ((typeof now._q === 'string' ? now._q : '') === next) return;
    set(withEncodedUserParams(now, { _q: next ? encodeURIComponent(next) : undefined, page: '1' }), 'push', true);
  }, []);

  React.useEffect(() => {
    const timer = setTimeout(() => apply(value.trim()), SEARCH_DELAY);
    return () => clearTimeout(timer);
  }, [value, apply]);

  // Cleared elsewhere (back button, another link): follow.
  React.useEffect(() => {
    setValue((typed) => (typed.trim() === current ? typed : current));
  }, [current]);

  React.useLayoutEffect(() => {
    if (open) input.current?.focus();
  }, [open]);

  if (!open) {
    return (
      <IconButton label={t('list.search', 'Search')} onClick={() => setOpen(true)}>
        <Search />
      </IconButton>
    );
  }
  return (
    <SearchForm
      onSubmit={(event: React.FormEvent) => {
        event.preventDefault();
        apply(value.trim());
      }}
    >
      <Searchbar
        ref={input}
        name="search"
        value={value}
        placeholder={placeholder}
        clearLabel={t('list.clearSearch', 'Clear')}
        onChange={(event: React.ChangeEvent<HTMLInputElement>) => setValue(event.target.value)}
        onClear={() => {
          setValue('');
          apply('');
        }}
        onBlur={(event: React.FocusEvent<HTMLInputElement>) => {
          if (!event.currentTarget.value && !event.currentTarget.parentElement?.contains(event.relatedTarget as Node)) setOpen(false);
        }}
      >
        {label}
      </Searchbar>
    </SearchForm>
  );
}

/** "Create new form": a name, and the address it makes (editable, like a collection entry's UID). */
function CreateFormModal({ open, onOpenChange, onCreated }: { open: boolean; onOpenChange: (open: boolean) => void; onCreated: (id: number) => void }) {
  const { t } = useT();
  const { toggleNotification } = useNotification();
  const [create, { isLoading }] = useFormsPluginCreateMutation();
  const [name, setName] = React.useState('');
  const [slug, setSlug] = React.useState('');
  const [slugEdited, setSlugEdited] = React.useState(false);
  const [errors, setErrors] = React.useState<Record<string, string>>({});
  const address = slugEdited ? slug : slugify(name);

  React.useEffect(() => {
    if (open) return;
    setName('');
    setSlug('');
    setSlugEdited(false);
    setErrors({});
  }, [open]);

  const slugError = errors.slug ?? (address && !SLUG_PATTERN.test(address) ? t('list.slugInvalid', 'Lower-case letters, digits and dashes') : undefined);

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!name.trim() || !address || slugError) return;
    try {
      const form = await create({ name: name.trim(), slug: address, definition: createDefinition({ locales: ['en', 'fr'], defaultLocale: 'en' }) }).unwrap();
      onOpenChange(false);
      onCreated(form.id);
    } catch (failure) {
      const fields = fieldErrors(failure);
      setErrors(fields);
      if (!Object.keys(fields).length) toggleNotification({ type: 'danger', message: apiErrorLines(failure).join(' · ') });
    }
  };

  return (
    <Modal.Root open={open} onOpenChange={onOpenChange}>
      <Modal.Content>
        <form onSubmit={(event) => void submit(event)} noValidate>
          <Modal.Header>
            <Modal.Title>{t('list.createTitle', 'Create a form')}</Modal.Title>
          </Modal.Header>
          <Modal.Body>
            <Grid.Root gap={4}>
              <Grid.Item col={12} direction="column" alignItems="stretch">
                <Field.Root name="name" required error={errors.name} hint={t('list.nameHint', 'Only shown in the admin. The title visitors see is set in the settings.')}>
                  <Field.Label>{t('list.name', 'Name')}</Field.Label>
                  <TextInput
                    autoFocus
                    value={name}
                    placeholder={t('list.newPlaceholder', 'Name, e.g. Volunteer sign-up')}
                    onChange={(event: React.ChangeEvent<HTMLInputElement>) => setName(event.target.value)}
                    data-testid="new-form-name"
                  />
                  <Field.Hint />
                  <Field.Error />
                </Field.Root>
              </Grid.Item>
              <Grid.Item col={12} direction="column" alignItems="stretch">
                <Field.Root name="slug" required error={slugError} hint={t('list.slugPreview', 'Address: /forms/{slug}', { slug: address || '…' })}>
                  <Field.Label>{t('settings.slug', 'Slug (in the URL)')}</Field.Label>
                  <TextInput
                    value={address}
                    onChange={(event: React.ChangeEvent<HTMLInputElement>) => {
                      setSlugEdited(true);
                      setSlug(event.target.value.toLowerCase());
                      setErrors(({ slug: _drop, ...rest }) => rest);
                    }}
                    data-testid="new-form-slug"
                  />
                  <Field.Hint />
                  <Field.Error />
                </Field.Root>
              </Grid.Item>
            </Grid.Root>
          </Modal.Body>
          <Modal.Footer>
            <Modal.Close>
              <Button variant="tertiary">{t('common.cancel', 'Cancel')}</Button>
            </Modal.Close>
            <Button type="submit" loading={isLoading} disabled={!name.trim() || !address || Boolean(slugError)} data-testid="new-form-create">
              {t('list.create', 'Create')}
            </Button>
          </Modal.Footer>
        </form>
      </Modal.Content>
    </Modal.Root>
  );
}
