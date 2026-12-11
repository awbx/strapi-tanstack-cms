/**
 * Scheduled changes of a form in the builder header, like the Content
 * Manager's scheduled publishing (Releases): a "Scheduled" indicator whose
 * popover lists what is planned (change the time, cancel), with a warning
 * when the draft changed after a publish was scheduled; the time picker
 * used by the Publish modal and by "Schedule close / reopen" (header menu).
 *
 * Routes (feat/forms-schedule): POST /forms/forms/:id/schedule
 * `{ publishAt, action }` and DELETE /forms/forms/:id/schedule/:scheduleId,
 * both answering `{ schedules }`.
 */
import * as React from 'react';

import { Box, Button, DateTimePicker, Field, Flex, Modal, Popover, Typography } from '@strapi/design-system';
import { Clock, WarningCircle } from '@strapi/icons';
import { useFetchClient, useNotification } from '@strapi/strapi/admin';

import { API, errorCode, errorLines, type FormAdmin, type Schedule, type ScheduleAction, type ScheduleLists } from '../api';
import { scheduleActionText } from '../components/ScheduleBadge';
import { adminTimeZone, formatScheduleTime, headerSchedule, MAX_SCHEDULE_DAYS, pendingSchedules, readScheduleLists, scheduleProblem } from '../lib/schedule';
import { useT, type Translate } from '../utils/i18n';

export const problemText = (t: Translate, problem: ReturnType<typeof scheduleProblem>) =>
  problem === 'missing'
    ? t('schedule.missing', 'Choose a date and a time.')
    : problem === 'past'
      ? t('schedule.past', 'Choose a time in the future.')
      : problem === 'tooFar'
        ? t('schedule.tooFar', 'Choose a time within a year.')
        : undefined;

/** A date and time in the future (within a year), with the admin's time zone shown. */
export function ScheduleTimeField({ value, onChange, showError }: { value: Date | null; onChange: (date: Date | null) => void; showError?: boolean }) {
  const { t, locale } = useT();
  const problem = scheduleProblem(value);
  const now = new Date();
  return (
    <Field.Root name="publishAt" error={showError ? problemText(t, problem) : undefined} hint={t('schedule.timeZone', 'Time zone: {zone}', { zone: adminTimeZone() })} required>
      <Field.Label>{t('schedule.when', 'Date and time')}</Field.Label>
      <DateTimePicker
        locale={locale}
        value={value}
        minDate={now}
        maxDate={new Date(now.getTime() + MAX_SCHEDULE_DAYS * 24 * 3600 * 1000)}
        dateLabel={t('schedule.date', 'Date')}
        timeLabel={t('schedule.time', 'Time')}
        onChange={(date: Date | undefined) => onChange(date ?? null)}
        onClear={() => onChange(null)}
        clearLabel={t('schedule.clear', 'Clear')}
      />
      <Field.Hint />
      <Field.Error />
    </Field.Root>
  );
}

/** Sends a schedule or cancels one; returns the form's lists after it (null when refused, already notified). */
export function useScheduleApi(formId: number) {
  const { t } = useT();
  const { post, del } = useFetchClient();
  const { toggleNotification } = useNotification();
  const refused = (failure: unknown) => {
    const { code } = errorCode(failure);
    const known: Record<string, string> = {
      PAST: t('schedule.past', 'Choose a time in the future.'),
      TOO_FAR: t('schedule.tooFar', 'Choose a time within a year.'),
      NOT_PUBLISHED: t('schedule.notPublished', 'Publish the form (or schedule its publication before that time) first.'),
      RUNNING: t('schedule.running', 'This schedule is running right now: it can no longer be cancelled.'),
    };
    toggleNotification({ type: 'danger', message: (code && known[code]) || errorLines(failure).join(' · ') });
  };
  return {
    create: async (action: ScheduleAction, at: Date): Promise<ScheduleLists | null> => {
      try {
        const { data } = await post(`${API}/forms/${formId}/schedule`, { publishAt: at.toISOString(), action });
        return readScheduleLists(data);
      } catch (failure) {
        refused(failure);
        return null;
      }
    },
    /** Cancels a pending schedule or dismisses a failed one. */
    cancel: async (id: Schedule['id']): Promise<ScheduleLists | null> => {
      try {
        const { data } = await del(`${API}/forms/${formId}/schedule/${id}`);
        return readScheduleLists(data);
      } catch (failure) {
        refused(failure);
        return null;
      }
    },
  };
}

/** "Schedule close / reopen", or changing the time of a pending schedule. */
export function ScheduleDialog({ form, action, replacing, open, onOpenChange, onScheduled }: { form: FormAdmin; action: ScheduleAction; replacing?: Schedule; open: boolean; onOpenChange: (open: boolean) => void; onScheduled: (lists: ScheduleLists) => void }) {
  const { t } = useT();
  const api = useScheduleApi(form.id);
  const [at, setAt] = React.useState<Date | null>(null);
  const [tried, setTried] = React.useState(false);
  const [busy, setBusy] = React.useState(false);
  React.useEffect(() => {
    if (!open) return;
    setAt(replacing ? new Date(replacing.publishAt) : null);
    setTried(false);
  }, [open, replacing]);
  const title = replacing ? t('schedule.changeTitle', 'Change the scheduled time') : action === 'close' ? t('schedule.closeTitle', 'Schedule closing the form') : action === 'open' ? t('schedule.openTitle', 'Schedule reopening the form') : t('schedule.publishTitle', 'Schedule the publication');
  const submit = async () => {
    setTried(true);
    if (scheduleProblem(at) || !at) return;
    setBusy(true);
    try {
      // A new time is a new schedule; the old one is cancelled once the new one is accepted.
      let lists = await api.create(replacing?.action ?? action, at);
      // A new publish replaces the pending one on the server; close / reopen add up, so the old time goes.
      if (lists && replacing && replacing.action !== 'publish') lists = (await api.cancel(replacing.id)) ?? lists;
      if (lists) {
        onScheduled(lists);
        onOpenChange(false);
      }
    } finally {
      setBusy(false);
    }
  };
  return (
    <Modal.Root open={open} onOpenChange={onOpenChange}>
      <Modal.Content>
        <Modal.Header>
          <Modal.Title>{title}</Modal.Title>
        </Modal.Header>
        <Modal.Body>
          <Flex direction="column" alignItems="stretch" gap={4}>
            <Typography textColor="neutral600">
              {(replacing?.action ?? action) === 'close'
                ? t('schedule.closeHint', 'At that time the form stops taking answers and shows its closed message.')
                : (replacing?.action ?? action) === 'open'
                  ? t('schedule.openHint', 'At that time the form takes answers again.')
                  : t('schedule.publishHint', 'At that time the version you reviewed goes live.')}
            </Typography>
            <ScheduleTimeField value={at} onChange={setAt} showError={tried} />
          </Flex>
        </Modal.Body>
        <Modal.Footer>
          <Modal.Close>
            <Button variant="tertiary">{t('common.cancel', 'Cancel')}</Button>
          </Modal.Close>
          <Button loading={busy} onClick={() => void submit()} data-testid="schedule-confirm">
            {t('schedule.confirm', 'Schedule')}
          </Button>
        </Modal.Footer>
      </Modal.Content>
    </Modal.Root>
  );
}

/** The header's "Scheduled …" indicator with its popover (nothing when nothing is scheduled). */
export function ScheduleIndicator({ form, onSchedules }: { form: FormAdmin; onSchedules: (lists: ScheduleLists) => void }) {
  const { t, locale } = useT();
  const api = useScheduleApi(form.id);
  const state = headerSchedule(form);
  const [changing, setChanging] = React.useState<Schedule | null>(null);
  if (!state.next && !state.failed) return null;
  const pending = pendingSchedules(form);
  return (
    <>
      <Popover.Root>
        <Popover.Trigger>
          <Button variant={state.stale || state.failed ? 'danger-light' : 'tertiary'} startIcon={state.stale || state.failed ? <WarningCircle /> : <Clock />} data-testid="schedule-indicator">
            {state.next ? scheduleActionText(t, state.next.action, formatScheduleTime(state.next.publishAt, locale)) : t('schedule.failedShort', 'Schedule failed')}
          </Button>
        </Popover.Trigger>
        <Popover.Content sideOffset={4}>
          <Flex direction="column" alignItems="stretch" gap={3} padding={4} width="36rem" data-testid="schedule-popover">
            <Typography variant="sigma" textColor="neutral600" textTransform="uppercase">
              {t('schedule.title', 'Scheduled')}
            </Typography>
            {pending.map((item) => (
              <Box key={item.id} padding={3} background="neutral100" hasRadius>
                <Flex direction="column" alignItems="stretch" gap={2}>
                  <Typography fontWeight="bold" textColor="neutral800">
                    {scheduleActionText(t, item.action, formatScheduleTime(item.publishAt, locale))}
                  </Typography>
                  {item.createdBy && <Typography variant="pi" textColor="neutral600">{t('schedule.by', 'Scheduled by {name}', { name: item.createdBy.name })}</Typography>}
                  {item.action === 'publish' && item.draftChangedSince && (
                    <Flex gap={2} alignItems="flex-start">
                      <WarningCircle fill="warning600" aria-hidden />
                      <Typography variant="pi" textColor="warning700" data-testid="schedule-stale">
                        {t('schedule.stale', 'The draft changed since this was scheduled; the scheduled version is the one you reviewed. Reschedule to include the changes.')}
                      </Typography>
                    </Flex>
                  )}
                  <Flex gap={2}>
                    <Button size="S" variant="secondary" onClick={() => setChanging(item)}>
                      {item.action === 'publish' && item.draftChangedSince ? t('schedule.reschedule', 'Reschedule') : t('schedule.change', 'Change the time')}
                    </Button>
                    <Button
                      size="S"
                      variant="danger-light"
                      onClick={async () => {
                        const lists = await api.cancel(item.id);
                        if (lists) onSchedules(lists);
                      }}
                    >
                      {t('schedule.cancel', 'Cancel the schedule')}
                    </Button>
                  </Flex>
                </Flex>
              </Box>
            ))}
            {(form.failedSchedules ?? []).map((item) => (
              <Box key={`failed-${item.id}`} padding={3} background="danger100" hasRadius data-testid="schedule-failed">
                <Flex direction="column" alignItems="stretch" gap={2}>
                  <Typography fontWeight="bold" textColor="danger700">
                    {t('schedule.failedItem', 'Did not run: {what}', { what: scheduleActionText(t, item.action, formatScheduleTime(item.publishAt, locale)) })}
                  </Typography>
                  <Typography variant="pi" textColor="neutral800">{item.error}</Typography>
                  <Box>
                    <Button
                      size="S"
                      variant="tertiary"
                      onClick={async () => {
                        const lists = await api.cancel(item.id);
                        if (lists) onSchedules(lists);
                      }}
                    >
                      {t('schedule.dismiss', 'Dismiss')}
                    </Button>
                  </Box>
                </Flex>
              </Box>
            ))}
          </Flex>
        </Popover.Content>
      </Popover.Root>
      {changing && <ScheduleDialog form={form} action={changing.action} replacing={changing} open onOpenChange={(open) => !open && setChanging(null)} onScheduled={onSchedules} />}
    </>
  );
}
