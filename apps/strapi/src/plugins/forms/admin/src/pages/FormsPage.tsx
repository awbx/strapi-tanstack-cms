/**
 * The forms list: name, slug, status, availability, submissions; a new form
 * (an empty definition in the site's two locales) for managers.
 */
import * as React from 'react';

import { Badge, Box, Button, EmptyStateLayout, Flex, Table, Tbody, Td, TextInput, Th, Thead, Tr, Typography, Field } from '@strapi/design-system';
import { Plus } from '@strapi/icons';
import { Layouts, Page, useFetchClient, useNotification, useRBAC } from '@strapi/strapi/admin';
import { Link, useNavigate } from 'react-router-dom';

import { createDefinition } from '@cms/forms';

import { ACTIONS, PLUGIN_ID } from '../../../shared/constants';
import { errorLines, formatDate, type FormListItem } from '../api';

const STATUS_VARIANT = { draft: 'neutral', published: 'success', closed: 'secondary' } as const;

export const FormsPage = () => {
  const { get, post } = useFetchClient();
  const navigate = useNavigate();
  const { toggleNotification } = useNotification();
  const { allowedActions } = useRBAC({ manage: [{ action: ACTIONS.manage, subject: null }] });
  const [forms, setForms] = React.useState<FormListItem[] | null>(null);
  const [error, setError] = React.useState(false);
  const [name, setName] = React.useState('');
  const [creating, setCreating] = React.useState(false);

  React.useEffect(() => {
    get<{ data: FormListItem[] }>(`/${PLUGIN_ID}/forms`)
      .then(({ data }) => setForms(data.data))
      .catch(() => setError(true));
  }, [get]);

  async function create() {
    const slug = name.toLowerCase().normalize('NFKD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 100);
    if (!slug) return;
    setCreating(true);
    try {
      const { data } = await post<{ data: { id: number } }>(`/${PLUGIN_ID}/forms`, { name, slug, definition: createDefinition({ locales: ['en', 'fr'] }) });
      navigate(`forms/${data.data.id}`);
    } catch (failure) {
      toggleNotification({ type: 'danger', message: errorLines(failure).join(' · ') });
    } finally {
      setCreating(false);
    }
  }

  if (error) return <Page.Error />;
  if (!forms) return <Page.Loading />;

  return (
    <Page.Main>
      <Page.Title>Forms</Page.Title>
      <Layouts.Header title="Forms" subtitle={`${forms.length} ${forms.length === 1 ? 'form' : 'forms'}`} />
      <Layouts.Content>
        {allowedActions.canManage && (
          <Box paddingBottom={4}>
            <Flex gap={2} alignItems="flex-end">
              <Field.Root name="new-form" width="320px">
                <Field.Label>New form</Field.Label>
                <TextInput placeholder="Name, e.g. Volunteer sign-up" value={name} onChange={(event: React.ChangeEvent<HTMLInputElement>) => setName(event.target.value)} />
              </Field.Root>
              <Button startIcon={<Plus />} loading={creating} disabled={!name.trim()} onClick={() => void create()}>
                Create
              </Button>
            </Flex>
          </Box>
        )}
        {forms.length === 0 ? (
          <EmptyStateLayout content="No forms yet." />
        ) : (
          <Table colCount={6} rowCount={forms.length + 1}>
            <Thead>
              <Tr>
                <Th><Typography variant="sigma">Name</Typography></Th>
                <Th><Typography variant="sigma">Status</Typography></Th>
                <Th><Typography variant="sigma">Answers</Typography></Th>
                <Th><Typography variant="sigma">Access</Typography></Th>
                <Th><Typography variant="sigma">Updated</Typography></Th>
                <Th><Typography variant="sigma">Submissions</Typography></Th>
              </Tr>
            </Thead>
            <Tbody>
              {forms.map((form) => (
                <Tr key={form.id}>
                  <Td>
                    <Flex direction="column" alignItems="flex-start">
                      <Typography tag={Link} to={`forms/${form.id}`} textColor="primary600" fontWeight="semiBold">
                        {form.name}
                      </Typography>
                      <Typography variant="pi" textColor="neutral600">/forms/{form.slug}</Typography>
                    </Flex>
                  </Td>
                  <Td>
                    <Flex gap={1}>
                      <Badge variant={STATUS_VARIANT[form.formStatus]}>{form.formStatus}</Badge>
                      {form.version > 0 && <Badge>v{form.version}</Badge>}
                      {form.hasChanges && form.version > 0 && <Badge variant="warning">unpublished changes</Badge>}
                    </Flex>
                  </Td>
                  <Td><Typography>{form.formStatus === 'draft' ? '—' : form.availability}</Typography></Td>
                  <Td><Typography>{form.access}</Typography></Td>
                  <Td><Typography>{formatDate(form.updatedAt)}</Typography></Td>
                  <Td>
                    <Typography tag={Link} to={`forms/${form.id}/submissions`} textColor="primary600">
                      {form.submissionCount}
                      {form.maxSubmissions ? ` / ${form.maxSubmissions}` : ''}
                    </Typography>
                  </Td>
                </Tr>
              ))}
            </Tbody>
          </Table>
        )}
      </Layouts.Content>
    </Page.Main>
  );
};
