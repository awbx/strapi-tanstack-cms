/**
 * Composite and list fields: full name, postal address (with the country
 * list), country, language, and consent (with a link to the privacy page).
 */
import { COUNTRY_CODES, countryName, LANGUAGE_CODES, languageName, type JsonSchema } from '@cms/forms'
import { useMemo } from 'react'
import { useController } from 'react-hook-form'

import { useLocalizeHref } from '@/lib/i18n/queries'
import { useT } from '@/lib/i18n/use-t'
import { cn } from '@/lib/utils'

import { controlId, useFormRuntime } from '../context'
import { FieldShell, PartError, partDescribedBy, RequiredMark } from '../field-shell'
import { Combobox } from './combobox'
import { NATIVE_INPUT, textOf, type FieldProps } from './types'

/** Countries (or languages) by name in the locale, sorted. */
function useNamedOptions(kind: 'country' | 'language', locale: string) {
  return useMemo(() => {
    const codes = kind === 'country' ? COUNTRY_CODES : LANGUAGE_CODES
    const name = kind === 'country' ? countryName : languageName
    const collator = new Intl.Collator(locale)
    return codes.map((code) => ({ value: code, label: name(code, locale) || code })).sort((a, b) => collator.compare(a.label, b.label))
  }, [kind, locale])
}

const AUTOCOMPLETE: Record<string, string> = {
  first: 'given-name',
  last: 'family-name',
  line1: 'address-line1',
  line2: 'address-line2',
  city: 'address-level2',
  postalCode: 'postal-code',
  region: 'address-level1',
  country: 'country',
}

interface Part {
  key: string
  label: string
  required: boolean
  maxLength?: number
  wide?: boolean
}

function partsOf(def: JsonSchema | undefined, wide: string[] = []): Part[] {
  const required = new Set(def?.required ?? [])
  return Object.entries(def?.properties ?? {}).map(([key, part]) => ({ key, label: textOf(part.title) ?? key, required: required.has(key), maxLength: part.maxLength, wide: wide.includes(key) }))
}

function CompositeField({ props, def, wide }: { props: FieldProps; def: string; wide?: string[] }) {
  const { path, label, description, help, required, disabled } = props
  const { form, idPrefix, errors } = useFormRuntime()
  const { field } = useController({ name: path })
  const value = (field.value && typeof field.value === 'object' ? field.value : {}) as Record<string, string>
  const parts = partsOf(form.schema.$defs?.[def], wide)
  const countries = useNamedOptions('country', form.locale)
  const set = (key: string, next: string) => field.onChange({ ...value, [key]: next })
  return (
    <FieldShell path={path} label={label} description={description} help={help} required={required} disabled={disabled} group>
      {(control) => (
        <div className="grid gap-4 sm:grid-cols-2">
          {parts.map((part, index) => {
            const partPath = `${path}.${part.key}`
            const id = index === 0 ? control.id : controlId(idPrefix, partPath)
            // A part is required when the field is (an optional address may be left empty as a whole).
            const partRequired = required && part.required
            return (
              <div key={part.key} className={cn('flex flex-col gap-1.5', part.wide && 'sm:col-span-2')}>
                <label htmlFor={id} className="text-sm">
                  {part.label}
                  {partRequired && <RequiredMark />}
                </label>
                {part.key === 'country' ? (
                  <select
                    id={id}
                    autoComplete="country"
                    aria-describedby={partDescribedBy(idPrefix, errors, partPath)}
                    aria-invalid={errors[partPath] ? true : undefined}
                    aria-required={partRequired || undefined}
                    disabled={disabled}
                    value={value.country ?? ''}
                    onChange={(event) => set('country', event.target.value)}
                    onBlur={field.onBlur}
                    className={NATIVE_INPUT}
                  >
                    <option value="" />
                    {countries.map((country) => (
                      <option key={country.value} value={country.value}>
                        {country.label}
                      </option>
                    ))}
                  </select>
                ) : (
                  <input
                    id={id}
                    ref={index === 0 ? field.ref : undefined}
                    autoComplete={AUTOCOMPLETE[part.key] ?? 'off'}
                    aria-describedby={partDescribedBy(idPrefix, errors, partPath)}
                    aria-invalid={errors[partPath] ? true : undefined}
                    aria-required={partRequired || undefined}
                    disabled={disabled}
                    maxLength={part.maxLength}
                    value={value[part.key] ?? ''}
                    onChange={(event) => set(part.key, event.target.value)}
                    onBlur={field.onBlur}
                    className={NATIVE_INPUT}
                  />
                )}
                <PartError path={partPath} />
              </div>
            )
          })}
        </div>
      )}
    </FieldShell>
  )
}

export const FullNameField = (props: FieldProps) => <CompositeField props={props} def="cms.fullName" />
export const AddressField = (props: FieldProps) => <CompositeField props={props} def="cms.address" wide={['line1', 'line2']} />

function NamedListField({ props, kind }: { props: FieldProps; kind: 'country' | 'language' }) {
  const { path, label, description, help, placeholder, required, disabled } = props
  const t = useT()
  const { form } = useFormRuntime()
  const { field } = useController({ name: path })
  const options = useNamedOptions(kind, form.locale)
  const value = typeof field.value === 'string' ? field.value : ''
  return (
    <FieldShell path={path} label={label} description={description} help={help} required={required} disabled={disabled}>
      {(control) => (
        <Combobox
          id={control.id}
          label={label}
          buttonRef={field.ref}
          options={options}
          value={value ? [value] : []}
          onChange={([next]) => field.onChange(next)}
          onBlur={field.onBlur}
          disabled={disabled}
          invalid={control.invalid}
          required={required}
          describedBy={control.describedBy}
          placeholder={placeholder}
          searchLabel={kind === 'country' ? t('formBuilder.searchCountry') : t('formBuilder.searchLanguage')}
        />
      )}
    </FieldShell>
  )
}

export const CountryField = (props: FieldProps) => <NamedListField props={props} kind="country" />
export const LanguageField = (props: FieldProps) => <NamedListField props={props} kind="language" />

export function ConsentField(props: FieldProps) {
  const { path, schema, label, description, help, required, disabled } = props
  const t = useT()
  const localize = useLocalizeHref()
  const { idPrefix, errors } = useFormRuntime()
  const { field } = useController({ name: path })
  const link = schema['x-cms']?.link
  const id = controlId(idPrefix, path)
  const error = errors[path]
  const describedBy = [description && `${id}-description`, help && `${id}-help`, error && `${id}-error`].filter(Boolean).join(' ') || undefined
  return (
    <div className="flex flex-col gap-2" data-field={path}>
      {description && (
        <p id={`${id}-description`} className="text-sm text-muted-foreground">
          {description}
        </p>
      )}
      <div className="flex items-start gap-3">
        <input
          id={id}
          ref={field.ref}
          type="checkbox"
          name={field.name}
          checked={field.value === true}
          disabled={disabled}
          aria-describedby={describedBy}
          aria-invalid={error ? true : undefined}
          aria-required={required || undefined}
          onChange={(event) => field.onChange(event.target.checked ? true : undefined)}
          onBlur={field.onBlur}
          className="mt-0.5 size-5 shrink-0 cursor-pointer rounded accent-primary disabled:cursor-not-allowed"
        />
        <div className="flex flex-col gap-1 text-sm leading-6">
          <label htmlFor={id} className={cn('cursor-pointer', error && 'text-destructive')}>
            {label}
            {required && <RequiredMark />}
          </label>
          {link && typeof link === 'object' && typeof link.href === 'string' && /^(https?:\/\/|\/(?!\/))/.test(link.href) && (
            // A new tab: the answers stay where they are (and an embed's frame is not navigated away).
            <a href={link.href.startsWith('/') ? localize(link.href) : link.href} target="_blank" rel="noopener noreferrer" className="w-fit text-primary underline decoration-primary/30 underline-offset-4 hover:decoration-primary">
              {textOf(link.label) ?? link.href}
              <span className="sr-only"> {t('content.newTab')}</span>
            </a>
          )}
        </div>
      </div>
      {help && (
        <p id={`${id}-help`} className="ps-8 text-sm text-muted-foreground">
          {help}
        </p>
      )}
      {error && (
        <p id={`${id}-error`} className="ps-8 text-sm font-medium text-destructive" data-field-error={path}>
          {error}
        </p>
      )}
    </div>
  )
}
