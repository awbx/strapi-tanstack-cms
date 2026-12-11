/**
 * One form, as JSON: its settings (access, dates, capacity, success,
 * notifications, webhooks, roles, retention) and its definition
 * (packages/forms/SPEC.md). "Check" asks the server for the definition's
 * errors and warnings (JSON pointers); "Save" stores the draft; "Publish"
 * makes it the live version (a new immutable version when it changed).
 * The visual builder replaces this page in phase 2.
 */
import * as React from 'react';

import { Alert, Badge, Box, Button, Field, Flex, Grid, Textarea, Typography } from '@strapi/design-system';
import { Layouts, Page, useFetchClient, useNotification, useRBAC } from '@strapi/strapi/admin';
import { Link, useNavigate, useParams } from 'react-router-dom';

import { ACTIONS, PLUGIN_ID } from '../../../shared/constants';
import { errorLines, SETTING_KEYS, type DefinitionReport } from '../api';

type FormData = Record<string, unknown> & { id: number; name: string; slug: string; formStatus: string; version: number; hasChanges: boolean; availability: string; definition: unknown };

const pretty = (value: unknown) => JSON.stringify(value, null, 2);
const settingsOf = (form: FormData) => Object.fromEntries(SETTING_KEYS.map((key) => [key, form[key] ?? null]));

export const FormEditPage = () => {
  const { id } = useParams();
  const navigate = useNavigate();
  const { get, put, post, del } = useFetchClient();
  const { toggleNotification } = useNotification();
  const { allowedActions } = useRBAC({ manage: [{ action: ACTIONS.manage, subject: null }] });
  const canManage = allowedActions.canManage;
  const [form, setForm] = React.useState<FormData | null>(null);
  const [error, setError] = React.useState(false);
  const [settings, setSettings] = React.useState('');
  const [definition, setDefinition] = React.useState('');
  const [problems, setProblems] = React.useState<string[]>([]);
  const [report, setReport] = React.useState<DefinitionReport | null>(null);
  const [busy, setBusy] = React.useState<string | null>(null);

  const load = React.useCallback(
    (data: FormData) => {
      setForm(data);
      setSettings(pretty(settingsOf(data)));
      setDefinition(pretty(data.definition));
    },
    [],
  );

  React.useEffect(() => {
    get<{ data: FormData }>(`/${PLUGIN_ID}/forms/${id}`)
      .then(({ data }) => load(data.data))
      .catch(() => setError(true));
  }, [get, id, load]);

  /** Both editors parsed, or the JSON syntax errors. */
  function parsed(): { settings: Record<string, unknown>; definition: unknown } | null {
    try {
      const values = { settings: JSON.parse(settings) as Record<string, unknown>, definition: JSON.parse(definition) as unknown };
      return values;
    } catch (failure) {
      setProblems([`Not valid JSON: ${(failure as Error).message}`]);
      return null;
    }
  }

  async function run(name: string, task: () => Promise<void>) {
    setBusy(name);
    setProblems([]);
    try {
      await task();
    } catch (failure) {
      setProblems(errorLines(failure));
    } finally {
      setBusy(null);
    }
  }

  const check = () =>
    run('check', async () => {
      const values = parsed();
      if (!values) return;
      const { data } = await post<{ data: DefinitionReport }>(`/${PLUGIN_ID}/forms/validate`, { definition: values.definition });
      setReport(data.data);
    });

  const save = () =>
    run('save', async () => {
      const values = parsed();
      if (!values) return;
      const { data } = await put<{ data: FormData }>(`/${PLUGIN_ID}/forms/${id}`, { ...values.settings, definition: values.definition });
      load(data.data);
      setReport(null);
      toggleNotification({ type: 'success', message: 'Saved' });
    });

  const publish = () =>
    run('publish', async () => {
      const { data } = await post<{ data: FormData & { newVersion: boolean } }>(`/${PLUGIN_ID}/forms/${id}/publish`);
      load(data.data);
      toggleNotification({ type: 'success', message: data.data.newVersion ? `Published as version ${data.data.version}` : 'Published (no change since the last version)' });
    });

  const close = () =>
    run('close', async () => {
      const { data } = await put<{ data: FormData }>(`/${PLUGIN_ID}/forms/${id}`, { formStatus: form?.formStatus === 'closed' ? 'published' : 'closed' });
      load(data.data);
    });

  const duplicate = () =>
    run('duplicate', async () => {
      const { data } = await post<{ data: { id: number } }>(`/${PLUGIN_ID}/forms/${id}/duplicate`);
      navigate(`../forms/${data.data.id}`, { relative: 'path' });
    });

  const remove = () =>
    run('delete', async () => {
      if (!window.confirm('Delete this form with all its versions, submissions and files?')) return;
      await del(`/${PLUGIN_ID}/forms/${id}`);
      navigate(`/plugins/${PLUGIN_ID}`);
    });

  if (error) return <Page.Error />;
  if (!form) return <Page.Loading />;

  return (
    <Page.Main>
      <Page.Title>{form.name}</Page.Title>
      <Layouts.Header
        title={form.name}
        subtitle={
          <Flex gap={2}>
            <Badge>{form.formStatus}</Badge>
            {form.version > 0 && <Badge>live: v{form.version}</Badge>}
            {form.hasChanges && <Badge variant="warning">draft differs from the live version</Badge>}
            <Typography variant="pi">/forms/{form.slug} · {form.availability}</Typography>
          </Flex>
        }
        navigationAction={<Link to={`/plugins/${PLUGIN_ID}`}>All forms</Link>}
        primaryAction={
          canManage ? (
            <Flex gap={2}>
              <Button variant="tertiary" loading={busy === 'check'} onClick={() => void check()}>Check</Button>
              <Button variant="secondary" loading={busy === 'save'} onClick={() => void save()}>Save draft</Button>
              <Button loading={busy === 'publish'} onClick={() => void publish()}>Publish</Button>
            </Flex>
          ) : undefined
        }
      />
      <Layouts.Content>
        <Flex direction="column" alignItems="stretch" gap={4}>
          <Flex gap={2}>
            <Button variant="tertiary" tag={Link} to="submissions">Submissions</Button>
            {canManage && form.formStatus !== 'draft' && (
              <Button variant="tertiary" loading={busy === 'close'} onClick={() => void close()}>{form.formStatus === 'closed' ? 'Reopen' : 'Close'}</Button>
            )}
            {canManage && <Button variant="tertiary" loading={busy === 'duplicate'} onClick={() => void duplicate()}>Duplicate</Button>}
            {canManage && <Button variant="danger-light" loading={busy === 'delete'} onClick={() => void remove()}>Delete</Button>}
          </Flex>
          {problems.length > 0 && (
            <Alert variant="danger" title="Not saved" closeLabel="Close" onClose={() => setProblems([])}>
              {problems.map((line) => (
                <Typography key={line} tag="p">{line}</Typography>
              ))}
            </Alert>
          )}
          {report && (
            <Alert variant={report.ok ? 'success' : 'danger'} title={report.ok ? 'The definition is valid' : 'The definition has errors'} closeLabel="Close" onClose={() => setReport(null)}>
              {[...report.errors.map((issue) => ({ ...issue, kind: 'Error' })), ...report.warnings.map((issue) => ({ ...issue, kind: 'Warning' }))].map((issue) => (
                <Typography key={`${issue.kind}${issue.pointer}${issue.message}`} tag="p">
                  {issue.kind} at <code>{issue.pointer || '/'}</code>: {issue.message}
                </Typography>
              ))}
            </Alert>
          )}
          <Grid.Root gap={4}>
            <Grid.Item col={4} s={12} direction="column" alignItems="stretch">
              <Field.Root name="settings" hint="Access, dates, capacity, success, notifications, webhooks, roles, retention (README Forms).">
                <Field.Label>Settings (JSON)</Field.Label>
                <Textarea disabled={!canManage} value={settings} onChange={(event: React.ChangeEvent<HTMLTextAreaElement>) => setSettings(event.target.value)} style={{ fontFamily: 'monospace', minHeight: 600 }} />
                <Field.Hint />
              </Field.Root>
            </Grid.Item>
            <Grid.Item col={8} s={12} direction="column" alignItems="stretch">
              <Field.Root name="definition" hint="JSON Schema 2020-12 + JSON Forms UI schema + x-cms (packages/forms/SPEC.md).">
                <Field.Label>Definition (JSON)</Field.Label>
                <Textarea disabled={!canManage} value={definition} onChange={(event: React.ChangeEvent<HTMLTextAreaElement>) => setDefinition(event.target.value)} style={{ fontFamily: 'monospace', minHeight: 600 }} />
                <Field.Hint />
              </Field.Root>
            </Grid.Item>
          </Grid.Root>
          <Box />
        </Flex>
      </Layouts.Content>
    </Page.Main>
  );
};
