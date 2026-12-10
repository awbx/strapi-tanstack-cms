/**
 * One request: its fields and relations, the history timeline, the comment
 * thread, and the transitions the state machine allows staff from here (with
 * a note). Actions need `plugin::workflow-example.review`.
 */
import * as React from 'react';

import { Badge, Box, Button, Divider, Field, Flex, Grid, Textarea, Typography } from '@strapi/design-system';
import { BackButton, Layouts, Page, useFetchClient, useNotification, useRBAC } from '@strapi/strapi/admin';
import { Check, Cross, Discuss, Pencil, Play } from '@strapi/icons';
import { useParams } from 'react-router-dom';

import {
  ACTION_LABELS,
  KIND_LABELS,
  STATUS_LABELS,
  formatDate,
  formatDateTime,
  type StaffRequest,
} from '../api';
import { StatusBadge } from '../components/StatusBadge';
import { PLUGIN_ID, REVIEW } from '../constants';

const ACTION_ICONS: Record<string, React.ReactElement> = {
  start_review: <Play />,
  request_changes: <Pencil />,
  approve: <Check />,
  reject: <Cross />,
};
const ACTION_VARIANTS: Record<string, 'default' | 'secondary' | 'success' | 'danger-light'> = {
  start_review: 'default',
  request_changes: 'secondary',
  approve: 'success',
  reject: 'danger-light',
};

const Card = ({ title, children }: { title: string; children: React.ReactNode }) => (
  <Box background="neutral0" hasRadius shadow="tableShadow" paddingTop={6} paddingBottom={6} paddingLeft={7} paddingRight={7}>
    <Flex direction="column" alignItems="stretch" gap={4}>
      <Typography variant="delta" tag="h2">
        {title}
      </Typography>
      {children}
    </Flex>
  </Box>
);

const FieldRow = ({ label, children }: { label: string; children: React.ReactNode }) => (
  <Flex direction="column" alignItems="flex-start" gap={1}>
    <Typography variant="sigma" textColor="neutral600">
      {label}
    </Typography>
    <Typography>{children || '—'}</Typography>
  </Flex>
);

type ApiError = { response?: { data?: { error?: { message?: string } } } };

export const RequestPage = () => {
  const { documentId } = useParams<{ documentId: string }>();
  const { get, post } = useFetchClient();
  const { toggleNotification } = useNotification();
  const {
    allowedActions: { canReview },
  } = useRBAC({ review: [{ action: REVIEW, subject: null }] });

  const [request, setRequest] = React.useState<StaffRequest | null>(null);
  const [error, setError] = React.useState(false);
  const [note, setNote] = React.useState('');
  const [comment, setComment] = React.useState('');
  const [busy, setBusy] = React.useState(false);

  const load = React.useCallback(
    () =>
      get<{ data: StaffRequest }>(`/${PLUGIN_ID}/requests/${documentId}`)
        .then(({ data }) => setRequest(data.data))
        .catch(() => setError(true)),
    [get, documentId],
  );
  React.useEffect(() => {
    load();
  }, [load]);

  const fail = (e: unknown) =>
    toggleNotification({ type: 'danger', message: (e as ApiError).response?.data?.error?.message ?? 'Something went wrong' });

  async function transition(to: string) {
    setBusy(true);
    try {
      const { data } = await post<{ data: StaffRequest }>(`/${PLUGIN_ID}/requests/${documentId}/transition`, { to, note: note || undefined });
      setRequest(data.data);
      setNote('');
      toggleNotification({ type: 'success', message: `Request ${STATUS_LABELS[data.data.status].toLowerCase()}` });
    } catch (e) {
      fail(e);
    } finally {
      setBusy(false);
    }
  }

  async function addComment(event: React.FormEvent) {
    event.preventDefault();
    setBusy(true);
    try {
      await post(`/${PLUGIN_ID}/requests/${documentId}/comments`, { body: comment });
      setComment('');
      await load();
    } catch (e) {
      fail(e);
    } finally {
      setBusy(false);
    }
  }

  if (error) return <Page.Error />;
  if (!request) return <Page.Loading />;

  const needsNote = request.transitions.some((t) => t.note === 'required');
  return (
    <Page.Main>
      <Page.Title>{request.title || 'Request'}</Page.Title>
      <Layouts.Header
        navigationAction={<BackButton fallback={`/plugins/${PLUGIN_ID}`} />}
        title={request.title || 'Untitled request'}
        subtitle={
          <Flex gap={2} paddingTop={1}>
            <StatusBadge status={request.status} />
            <Typography textColor="neutral600">
              {KIND_LABELS[request.kind]} · filed by {request.submitter?.username ?? 'a former user'} · updated {formatDateTime(request.updatedAt)}
            </Typography>
          </Flex>
        }
      />
      <Layouts.Content>
        <Grid.Root gap={4}>
          <Grid.Item col={8} s={12} xs={12} direction="column" alignItems="stretch" gap={4}>
            <Card title="Details">
              <Grid.Root gap={5}>
                <Grid.Item col={6} s={12} xs={12}>
                  <FieldRow label="Needed on">{formatDate(request.neededOn)}</FieldRow>
                </Grid.Item>
                <Grid.Item col={6} s={12} xs={12}>
                  <FieldRow label="Location">
                    {request.location ? `${request.location.name}${request.location.site ? `, ${request.location.site.name}` : ''}` : ''}
                  </FieldRow>
                </Grid.Item>
                <Grid.Item col={12}>
                  <FieldRow label="Description">{request.description}</FieldRow>
                </Grid.Item>
                {request.items.length > 0 && (
                  <Grid.Item col={12} direction="column" alignItems="stretch" gap={2}>
                    <Typography variant="sigma" textColor="neutral600">
                      Items
                    </Typography>
                    {request.items.map((item, index) => (
                      <Flex key={index} justifyContent="space-between" gap={4}>
                        <Typography>
                          {item.quantity} × {item.equipment?.name ?? 'Removed equipment'}
                          {item.equipment ? ` (${item.equipment.sku})` : ''}
                        </Typography>
                        <Typography textColor="neutral600">{item.note}</Typography>
                      </Flex>
                    ))}
                  </Grid.Item>
                )}
                {request.tags.length > 0 && (
                  <Grid.Item col={12} direction="column" alignItems="flex-start" gap={2}>
                    <Typography variant="sigma" textColor="neutral600">
                      Tags
                    </Typography>
                    <Flex gap={2} wrap="wrap">
                      {request.tags.map((tag) => (
                        <Badge key={tag.documentId}>{tag.name}</Badge>
                      ))}
                    </Flex>
                  </Grid.Item>
                )}
              </Grid.Root>
              <Divider />
              <Grid.Root gap={5}>
                <Grid.Item col={4} s={12} xs={12}>
                  <FieldRow label="Contact">{request.contactName}</FieldRow>
                </Grid.Item>
                <Grid.Item col={4} s={12} xs={12}>
                  <FieldRow label="Email">{request.contactEmail}</FieldRow>
                </Grid.Item>
                <Grid.Item col={4} s={12} xs={12}>
                  <FieldRow label="Phone">{request.contactPhone}</FieldRow>
                </Grid.Item>
                <Grid.Item col={12}>
                  <FieldRow label="Watchers">{request.watchers.map((w) => w.name).join(', ')}</FieldRow>
                </Grid.Item>
              </Grid.Root>
            </Card>

            <Card title={`Comments (${request.comments.length})`}>
              {request.comments.length === 0 && <Typography textColor="neutral600">No comment yet.</Typography>}
              {request.comments.map((c) => (
                <Box
                  key={c.documentId}
                  padding={4}
                  hasRadius
                  background={c.authorType === 'staff' ? 'primary100' : 'neutral100'}
                >
                  <Flex justifyContent="space-between" paddingBottom={1}>
                    <Typography fontWeight="bold">
                      {c.authorName}
                      {c.authorType === 'staff' ? ' (staff)' : ''}
                    </Typography>
                    <Typography variant="pi" textColor="neutral600">
                      {formatDateTime(c.createdAt)}
                    </Typography>
                  </Flex>
                  <Typography style={{ whiteSpace: 'pre-wrap' }}>{c.body}</Typography>
                </Box>
              ))}
              {canReview && (
                <form onSubmit={addComment}>
                  <Flex direction="column" alignItems="stretch" gap={2}>
                    <Field.Root name="comment">
                      <Field.Label>Reply to the requester</Field.Label>
                      <Textarea value={comment} onChange={(e: React.ChangeEvent<HTMLTextAreaElement>) => setComment(e.target.value)} maxLength={2000} />
                    </Field.Root>
                    <Flex justifyContent="flex-end">
                      <Button type="submit" variant="secondary" startIcon={<Discuss />} disabled={busy || !comment.trim()}>
                        Comment
                      </Button>
                    </Flex>
                  </Flex>
                </form>
              )}
            </Card>
          </Grid.Item>

          <Grid.Item col={4} s={12} xs={12} direction="column" alignItems="stretch" gap={4}>
            <Card title="Review">
              <FieldRow label="Reviewer">{request.reviewer?.name}</FieldRow>
              {request.lastNote && <FieldRow label="Note to the requester">{request.lastNote}</FieldRow>}
              {canReview && request.transitions.length > 0 ? (
                <Flex direction="column" alignItems="stretch" gap={3}>
                  {request.transitions.length > 1 || needsNote ? (
                    <Field.Root name="note" hint={needsNote ? 'Required to request changes or reject.' : undefined}>
                      <Field.Label>Note</Field.Label>
                      <Textarea value={note} onChange={(e: React.ChangeEvent<HTMLTextAreaElement>) => setNote(e.target.value)} maxLength={2000} />
                      <Field.Hint />
                    </Field.Root>
                  ) : null}
                  {request.transitions.map((t) => (
                    <Button
                      key={t.action}
                      fullWidth
                      size="L"
                      variant={ACTION_VARIANTS[t.action]}
                      startIcon={ACTION_ICONS[t.action]}
                      disabled={busy || (t.note === 'required' && !note.trim())}
                      onClick={() => transition(t.to)}
                    >
                      {ACTION_LABELS[t.action] ?? t.action}
                    </Button>
                  ))}
                </Flex>
              ) : (
                <Typography textColor="neutral600">
                  {request.transitions.length === 0 ? 'Nothing to do: waiting for the requester, or closed.' : 'You can read this request but not review it.'}
                </Typography>
              )}
            </Card>

            <Card title="History">
              <Flex direction="column" alignItems="stretch" gap={3}>
                <Typography variant="pi" textColor="neutral600">
                  Created {formatDateTime(request.createdAt)}
                </Typography>
                {request.history
                  .slice()
                  .reverse()
                  .map((h, index) => (
                    <Box key={index} paddingLeft={3} style={{ borderLeft: '2px solid var(--strapi-colors-neutral200, #dcdce4)' }}>
                      <Flex gap={2}>
                        <StatusBadge status={h.to} />
                        <Typography variant="pi" textColor="neutral600">
                          by {h.by === 'staff' ? 'staff' : 'the requester'} · {formatDateTime(h.at)}
                        </Typography>
                      </Flex>
                      {h.note && (
                        <Typography variant="omega" style={{ display: 'block', marginTop: 4 }}>
                          “{h.note}”
                        </Typography>
                      )}
                    </Box>
                  ))}
              </Flex>
            </Card>
          </Grid.Item>
        </Grid.Root>
      </Layouts.Content>
    </Page.Main>
  );
};
