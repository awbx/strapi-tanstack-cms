/**
 * Small labelled inputs on the design system, used by the builder's
 * property panel and the settings: text, translated text (one locale at a
 * time, the default locale's text as placeholder, a "missing" badge),
 * number, switch and select.
 */
import * as React from 'react';

import { Badge, Field, Flex, NumberInput, SingleSelect, SingleSelectOption, Textarea, TextInput, Toggle } from '@strapi/design-system';

import { translate, type Translatable } from '@cms/forms';

import { useT } from '../utils/i18n';

interface Base {
  name: string;
  label: string;
  hint?: string;
  error?: string;
  disabled?: boolean;
  required?: boolean;
}

export function TextRow({ name, label, hint, error, disabled, required, value, onChange, multiline, placeholder, type, onBlur }: Base & { value: string; onChange: (value: string) => void; multiline?: boolean; placeholder?: string; type?: string; onBlur?: () => void }) {
  return (
    <Field.Root name={name} hint={hint} error={error} required={required}>
      <Field.Label>{label}</Field.Label>
      {multiline ? (
        <Textarea disabled={disabled} value={value} placeholder={placeholder} onBlur={onBlur} onChange={(event: React.ChangeEvent<HTMLTextAreaElement>) => onChange(event.target.value)} />
      ) : (
        <TextInput disabled={disabled} type={type} value={value} placeholder={placeholder} onBlur={onBlur} onChange={(event: React.ChangeEvent<HTMLInputElement>) => onChange(event.target.value)} />
      )}
      <Field.Hint />
      <Field.Error />
    </Field.Root>
  );
}

/** One locale of a translated text. */
export function TranslatableRow({
  value,
  locale,
  defaultLocale,
  onChange,
  ...rest
}: Base & { value: Translatable | undefined | null; locale: string; defaultLocale: string; onChange: (text: string) => void; multiline?: boolean }) {
  const { t } = useT();
  const own = typeof value === 'string' ? (locale === defaultLocale ? value : '') : (value?.[locale] ?? '');
  const fallback = translate(value ?? '', defaultLocale, defaultLocale);
  const missing = !own && Boolean(fallback) && locale !== defaultLocale;
  return (
    <TextRow
      {...rest}
      label={rest.label}
      hint={missing ? t('inputs.missing', 'Not translated: the {locale} text is shown', { locale: defaultLocale.toUpperCase() }) : rest.hint}
      value={own}
      placeholder={locale === defaultLocale ? undefined : fallback}
      onChange={onChange}
    />
  );
}

/** A locale code badge, flagged when texts are missing in it. */
export function LocaleBadge({ locale, missing }: { locale: string; missing?: number }) {
  return (
    <Flex gap={1}>
      <span>{locale.toUpperCase()}</span>
      {missing ? <Badge variant="warning">{missing}</Badge> : null}
    </Flex>
  );
}

export function NumberRow({ name, label, hint, error, disabled, value, onChange, step }: Base & { value: number | undefined | null; onChange: (value: number | undefined) => void; step?: number }) {
  return (
    <Field.Root name={name} hint={hint} error={error}>
      <Field.Label>{label}</Field.Label>
      <NumberInput disabled={disabled} step={step} value={value ?? undefined} onValueChange={(next: number | undefined) => onChange(next)} />
      <Field.Hint />
      <Field.Error />
    </Field.Root>
  );
}

export function ToggleRow({ name, label, hint, disabled, checked, onChange }: Base & { checked: boolean; onChange: (checked: boolean) => void }) {
  const { t } = useT();
  return (
    <Field.Root name={name} hint={hint}>
      <Field.Label>{label}</Field.Label>
      <Toggle disabled={disabled} onLabel={t('inputs.on', 'Yes')} offLabel={t('inputs.off', 'No')} checked={checked} onChange={(event: React.ChangeEvent<HTMLInputElement>) => onChange(event.target.checked)} />
      <Field.Hint />
    </Field.Root>
  );
}

export function SelectRow({ name, label, hint, error, disabled, value, onChange, options, placeholder }: Base & { value: string | undefined; onChange: (value: string) => void; options: Array<{ value: string; label: string }>; placeholder?: string }) {
  return (
    <Field.Root name={name} hint={hint} error={error}>
      <Field.Label>{label}</Field.Label>
      <SingleSelect disabled={disabled} value={value ?? ''} placeholder={placeholder} onChange={(next: string | number) => onChange(String(next))}>
        {options.map((option) => (
          <SingleSelectOption key={option.value} value={option.value}>
            {option.label}
          </SingleSelectOption>
        ))}
      </SingleSelect>
      <Field.Hint />
      <Field.Error />
    </Field.Root>
  );
}

/** Calls `effect` once `value` has stopped changing for `ms`. */
export function useDebounced<T>(value: T, ms: number): T {
  const [debounced, setDebounced] = React.useState(value);
  React.useEffect(() => {
    const timer = setTimeout(() => setDebounced(value), ms);
    return () => clearTimeout(timer);
  }, [value, ms]);
  return debounced;
}
