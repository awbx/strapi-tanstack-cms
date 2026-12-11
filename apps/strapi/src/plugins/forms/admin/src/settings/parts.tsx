/**
 * Pieces of the settings screen: a section card (like the Content Manager's
 * edit view and the Settings pages), the date-time and staff pickers, and
 * the unsaved-changes guard.
 */
import * as React from 'react';

import { Box, Button, DateTimePicker, Dialog, Field, Flex, MultiSelect, MultiSelectOption, Typography } from '@strapi/design-system';
import { WarningCircle } from '@strapi/icons';
import { useBlocker } from 'react-router-dom';

import { useHasUnsavedChangesProvider, useUnsavedChanges } from '../components/UnsavedChanges';
import type { Reader } from '../lib/formsApi';
import { useT } from '../utils/i18n';

export function Section({ title, description, action, children, testId }: { title: string; description?: string; action?: React.ReactNode; children: React.ReactNode; testId?: string }) {
  const id = React.useId();
  return (
    <Box tag="section" aria-labelledby={id} background="neutral0" hasRadius shadow="tableShadow" paddingTop={6} paddingBottom={6} paddingLeft={7} paddingRight={7} data-testid={testId}>
      <Flex direction="column" alignItems="stretch" gap={4}>
        <Flex justifyContent="space-between" alignItems="flex-start" gap={4}>
          <Flex direction="column" alignItems="flex-start" gap={1}>
            <Typography id={id} variant="delta" tag="h2">
              {title}
            </Typography>
            {description && (
              <Typography variant="pi" textColor="neutral600">
                {description}
              </Typography>
            )}
          </Flex>
          {action}
        </Flex>
        {children}
      </Flex>
    </Box>
  );
}

/** A date and time in the admin's time zone; empty means no limit. */
export function DateTimeRow({ name, label, hint, error, disabled, value, onChange }: { name: string; label: string; hint?: string; error?: string; disabled?: boolean; value: string | null | undefined; onChange: (iso: string | null) => void }) {
  const { t, locale } = useT();
  const date = value ? new Date(value) : null;
  return (
    <Field.Root name={name} hint={hint} error={error}>
      <Field.Label>{label}</Field.Label>
      <DateTimePicker
        value={date && !Number.isNaN(date.getTime()) ? date : null}
        locale={locale}
        disabled={disabled}
        clearLabel={t('settings.clearDate', 'Clear')}
        dateLabel={t('settings.date', 'Date')}
        timeLabel={t('settings.time', 'Time')}
        onChange={(next?: Date) => onChange(next ? next.toISOString() : null)}
        onClear={() => onChange(null)}
      />
      <Field.Hint />
      <Field.Error />
    </Field.Root>
  );
}

/** Admin users who may read this form: the only possible staff recipients (addresses kept that lost access are shown, to remove). */
export function StaffPicker({ name, label, value, readers, disabled, error, onChange }: { name: string; label: string; value: string[]; readers: Reader[]; disabled: boolean; error?: string; onChange: (next: string[]) => void }) {
  const { t } = useT();
  const known = new Set(readers.map((reader) => reader.email.toLowerCase()));
  const lost = value.filter((address) => !known.has(address.toLowerCase()));
  return (
    <Field.Root name={name} error={error} hint={lost.length ? t('settings.staffLost', 'Crossed out: no longer an admin who may read this form (nothing is sent to them).') : undefined}>
      <Field.Label>{label}</Field.Label>
      <MultiSelect withTags disabled={disabled} placeholder={t('settings.staffPick', 'Choose admin users')} value={value} onChange={(next: string[]) => onChange(next)}>
        {readers.map((reader) => (
          <MultiSelectOption key={reader.email} value={reader.email}>{`${reader.name} <${reader.email}>`}</MultiSelectOption>
        ))}
        {lost.map((address) => (
          <MultiSelectOption key={address} value={address}>{`${address} ✕`}</MultiSelectOption>
        ))}
      </MultiSelect>
      <Field.Hint />
      <Field.Error />
    </Field.Root>
  );
}

/**
 * Asks before leaving with unsaved changes, like the Content Manager's edit
 * view: another page, and closing or reloading the browser tab. Switching
 * tabs of the same form is let through (the settings keep their draft).
 */
export function UnsavedChangesGuard(props: { when: () => boolean; onLeave?: () => void }) {
  // Inside a screen with its own guard (the builder): one blocker for both (React Router allows one).
  return useHasUnsavedChangesProvider() ? <RegisteredGuard {...props} /> : <StandaloneGuard {...props} />;
}

function RegisteredGuard({ when, onLeave }: { when: () => boolean; onLeave?: () => void }) {
  useUnsavedChanges(when, onLeave);
  return null;
}

function StandaloneGuard({ when, onLeave }: { when: () => boolean; onLeave?: () => void }) {
  const { t } = useT();
  const check = React.useRef(when);
  check.current = when;
  const blocker = useBlocker(({ currentLocation, nextLocation }) => check.current() && currentLocation.pathname !== nextLocation.pathname);

  React.useEffect(() => {
    const warn = (event: BeforeUnloadEvent) => {
      if (!check.current()) return;
      event.preventDefault();
      event.returnValue = '';
    };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, []);

  if (blocker.state !== 'blocked') return null;
  return (
    <Dialog.Root open onOpenChange={(open: boolean) => !open && blocker.reset?.()}>
      <Dialog.Content>
        <Dialog.Header>{t('settings.leaveTitle', 'Unsaved changes')}</Dialog.Header>
        <Dialog.Body icon={<WarningCircle width="24px" height="24px" fill="danger600" />}>
          <Typography textAlign="center">{t('settings.leaveBody', 'Your changes to the settings are not saved. Leave anyway?')}</Typography>
        </Dialog.Body>
        <Dialog.Footer>
          <Dialog.Cancel>
            <Button fullWidth variant="tertiary">
              {t('settings.stay', 'Stay')}
            </Button>
          </Dialog.Cancel>
          <Button fullWidth variant="danger" onClick={() => {
              onLeave?.();
              blocker.proceed?.();
            }}>
            {t('settings.leave', 'Leave without saving')}
          </Button>
        </Dialog.Footer>
      </Dialog.Content>
    </Dialog.Root>
  );
}
