/**
 * "Scheduling" panel in the edit view's side column (under Publish): the
 * entry's upcoming publish / unpublish in the locale being edited, a
 * date-time picker for each, cancel, and the last runs with their errors.
 * Times are picked and shown in the browser's time zone and sent as UTC.
 */
import * as React from 'react';
import { Badge, Box, Button, DateTimePicker, Field, Flex, IconButton, Typography } from '@strapi/design-system';
import { Trash } from '@strapi/icons';
import { useFetchClient, useNotification, useQueryParams } from '@strapi/strapi/admin';

import type { EntrySchedules, ScheduleAction, ScheduleItem } from '../../shared/types';
import { BASE, errorMessage, formatTime, relative, timeZoneLabel } from './api';

const LABEL: Record<ScheduleAction, string> = { publish: 'Publish at', unpublish: 'Unpublish at' };

function ScheduleRow({ item, canCancel, onCancel }: { item: ScheduleItem; canCancel: boolean; onCancel: (item: ScheduleItem) => void }) {
  return (
    <Flex gap={2} alignItems="center" justifyContent="space-between" background="neutral100" hasRadius padding={2}>
      <Flex direction="column" alignItems="flex-start" gap={0}>
        <Flex gap={2}>
          <Badge size="S" variant={item.action === 'publish' ? 'success' : 'warning'}>
            {item.action}
          </Badge>
          {item.status === 'running' && <Badge size="S">running</Badge>}
        </Flex>
        <Typography variant="omega" fontWeight="semiBold" textColor="neutral800">
          {formatTime(item.at)}
        </Typography>
        <Typography variant="pi" textColor="neutral600">
          {relative(item.at)}
          {item.scheduledBy ? ` · by ${item.scheduledBy}` : ''}
        </Typography>
      </Flex>
      {canCancel && item.status === 'pending' && (
        <IconButton label={`Cancel the scheduled ${item.action}`} variant="ghost" onClick={() => onCancel(item)}>
          <Trash />
        </IconButton>
      )}
    </Flex>
  );
}

function HistoryRow({ item }: { item: ScheduleItem }) {
  const failed = item.status === 'failed';
  return (
    <Box background={failed ? 'danger100' : undefined} hasRadius padding={failed ? 2 : 0}>
      <Typography variant="pi" textColor={failed ? 'danger700' : 'neutral600'} tag="p">
        {item.action === 'publish' ? 'Publish' : 'Unpublish'} {formatTime(item.at)}: {item.status}
      </Typography>
      {failed && item.error && (
        <Typography variant="pi" textColor="danger700" tag="p" style={{ whiteSpace: 'pre-wrap', wordBreak: 'break-word' }}>
          {item.error}
        </Typography>
      )}
    </Box>
  );
}

function Picker({ action, pending, onSchedule, busy }: { action: ScheduleAction; pending?: ScheduleItem; onSchedule: (action: ScheduleAction, at: Date) => void; busy: boolean }) {
  const [value, setValue] = React.useState<Date | undefined>(pending ? new Date(pending.at) : undefined);
  React.useEffect(() => setValue(pending ? new Date(pending.at) : undefined), [pending?.at]); // eslint-disable-line react-hooks/exhaustive-deps
  const changed = value && (!pending || value.getTime() !== Date.parse(pending.at));
  return (
    <Flex direction="column" alignItems="stretch" gap={1}>
      <Field.Root name={`schedule-${action}`}>
        <Field.Label>{LABEL[action]}</Field.Label>
        <DateTimePicker
          value={value ?? null}
          // The picker keeps the current seconds: run on the minute picked.
          onChange={(date) => setValue(date ? new Date(new Date(date).setSeconds(0, 0)) : undefined)}
          onClear={() => setValue(undefined)}
          clearLabel="Clear"
          minDate={new Date()}
          step={5}
          size="S"
        />
      </Field.Root>
      <Button variant="secondary" size="S" fullWidth disabled={!changed || busy} onClick={() => value && onSchedule(action, value)}>
        {pending ? `Change ${action} time` : `Schedule ${action}`}
      </Button>
    </Flex>
  );
}

function ScheduleContent({ model, documentId, locale }: { model: string; documentId: string; locale: string | null }) {
  const { get, post, del } = useFetchClient();
  const { toggleNotification } = useNotification();
  const [data, setData] = React.useState<EntrySchedules | null>(null);
  const [failure, setFailure] = React.useState<string | null>(null);
  const [busy, setBusy] = React.useState(false);

  const load = React.useCallback(async () => {
    try {
      const params = new URLSearchParams({ contentType: model, documentId, ...(locale ? { locale } : {}) });
      const res = await get<{ data: EntrySchedules }>(`${BASE}/entry?${params}`);
      setData(res.data.data);
      setFailure(null);
    } catch (error) {
      setFailure(errorMessage(error));
    }
  }, [get, model, documentId, locale]);

  React.useEffect(() => {
    load();
  }, [load]);

  const run = async (work: () => Promise<unknown>, success: string) => {
    setBusy(true);
    try {
      await work();
      toggleNotification({ type: 'success', message: success });
    } catch (error) {
      toggleNotification({ type: 'danger', message: errorMessage(error) });
    } finally {
      setBusy(false);
      load();
    }
  };

  const schedule = (action: ScheduleAction, at: Date) =>
    run(() => post(`${BASE}/schedules`, { contentType: model, documentId, locale, action, at: at.toISOString() }), `${action === 'publish' ? 'Publish' : 'Unpublish'} scheduled for ${formatTime(at.toISOString())}`);
  const cancel = (item: ScheduleItem) => run(() => del(`${BASE}/schedules/${item.id}`), `Scheduled ${item.action} cancelled`);

  if (failure) return <Typography variant="pi" textColor="danger600">{failure}</Typography>;
  if (!data) return <Typography variant="pi" textColor="neutral600">Loading…</Typography>;

  const pendingOf = (action: ScheduleAction) => data.pending.find((item: ScheduleItem) => item.action === action && item.status === 'pending');

  return (
    <Flex direction="column" alignItems="stretch" gap={3} width="100%">
      {data.pending.length > 0 ? (
        <Flex direction="column" alignItems="stretch" gap={2}>
          {data.pending.map((item: ScheduleItem) => (
            <ScheduleRow key={item.id} item={item} canCancel={data.canSchedule && !busy} onCancel={cancel} />
          ))}
        </Flex>
      ) : (
        <Typography variant="pi" textColor="neutral600">
          Nothing scheduled{locale ? ` for ${locale}` : ''}.
        </Typography>
      )}
      {data.canSchedule ? (
        <>
          <Picker action="publish" pending={pendingOf('publish')} onSchedule={schedule} busy={busy} />
          <Picker action="unpublish" pending={pendingOf('unpublish')} onSchedule={schedule} busy={busy} />
        </>
      ) : (
        <Typography variant="pi" textColor="neutral600">
          Only roles that can publish this entry can schedule it.
        </Typography>
      )}
      <Typography variant="pi" textColor="neutral600">
        Times in {timeZoneLabel()}.{locale ? ` Applies to the ${locale} version only.` : ''}
      </Typography>
      {data.history.length > 0 && (
        <Flex direction="column" alignItems="stretch" gap={1}>
          <Typography variant="sigma" textColor="neutral600">
            Last runs
          </Typography>
          {data.history.map((item: ScheduleItem) => (
            <HistoryRow key={item.id} item={item} />
          ))}
        </Flex>
      )}
    </Flex>
  );
}

/** The edit view's context (Strapi's EditViewContext; @strapi/content-manager is not a direct dependency). */
interface PanelProps {
  activeTab: 'draft' | 'published' | null;
  model: string;
  documentId?: string;
  document?: { locale?: string | null };
}

export const SchedulePanel = ({ model, documentId, document, activeTab }: PanelProps) => {
  const [{ query }] = useQueryParams<{ plugins?: { i18n?: { locale?: string } } }>();
  // Only the project's types with draft & publish (activeTab is null without it).
  if (activeTab === null || !model.startsWith('api::')) return null;
  const locale = document?.locale ?? query.plugins?.i18n?.locale ?? null;
  return {
    title: 'Scheduling',
    content: documentId ? (
      <ScheduleContent key={`${documentId}:${locale}`} model={model} documentId={documentId} locale={locale} />
    ) : (
      <Typography variant="pi" textColor="neutral600">
        Save the entry first, then schedule its publication.
      </Typography>
    ),
  };
};
