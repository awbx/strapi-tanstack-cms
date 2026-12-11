/**
 * Choices: select (native, or searchable), multiple select, radio buttons,
 * checkboxes, yes/no, image choice, "Other…" with a free answer, and a
 * dropdown of a Strapi collection's entries (options from the server).
 */
import { choiceOptions, defaultText } from '@cms/forms'
import { useQuery } from '@tanstack/react-query'
import { useDeferredValue, useState } from 'react'
import { useController } from 'react-hook-form'

import { normalizeStrapiUrl } from '@/lib/utils/url'
import { useT } from '@/lib/i18n/use-t'
import { cn } from '@/lib/utils'

import { formQueries } from '../api'
import { controlId, useFormRuntime } from '../context'
import { FieldShell } from '../field-shell'
import { Combobox } from './combobox'
import { NATIVE_INPUT, textOf, type FieldProps } from './types'

const OTHER = '\u0000other'

function useOptions(props: FieldProps) {
  return choiceOptions(props.schema).map((option) => ({ ...option, label: String(option.label), alt: typeof option.alt === 'string' ? option.alt : undefined }))
}

function otherLabelOf(props: FieldProps, locale: string, fallback: string) {
  return textOf(props.schema['x-cms']?.otherLabel) ?? (defaultText('other', locale) || fallback)
}

/** The free answer under an "Other…" choice. */
function OtherInput({ id, label, value, onChange, disabled, describedBy, invalid }: { id: string; label: string; value: string; onChange: (value: string) => void; disabled: boolean; describedBy?: string; invalid: boolean }) {
  const t = useT()
  return (
    <div className="ms-7 flex flex-col gap-1.5">
      <label htmlFor={id} className="sr-only">
        {label}
      </label>
      <input
        id={id}
        className={NATIVE_INPUT}
        placeholder={t('formBuilder.otherPlaceholder')}
        value={value}
        maxLength={200}
        disabled={disabled}
        aria-describedby={describedBy}
        aria-invalid={invalid || undefined}
        onChange={(event) => onChange(event.target.value)}
      />
    </div>
  )
}

export function SelectField(props: FieldProps) {
  const { path, schema, label, description, help, placeholder, required, disabled } = props
  const t = useT()
  const { form, idPrefix } = useFormRuntime()
  const { field } = useController({ name: path })
  const options = useOptions(props)
  const allowOther = schema['x-cms']?.allowOther === true
  const value = typeof field.value === 'string' ? field.value : ''
  const isOption = options.some((option) => option.value === value)
  const [otherMode, setOtherMode] = useState(allowOther && !!value && !isOption)
  const other = allowOther && (otherMode || (!!value && !isOption))
  const otherLabel = otherLabelOf(props, form.locale, t('formBuilder.otherChoice'))
  const searchable = schema['x-cms']?.searchable === true

  return (
    <FieldShell path={path} label={label} description={description} help={help} required={required} disabled={disabled}>
      {(control) => (
        <div className="flex flex-col gap-2">
          {searchable ? (
            <Combobox
              id={control.id}
              label={label}
              buttonRef={field.ref}
              options={[...options, ...(allowOther ? [{ value: OTHER, label: otherLabel }] : [])]}
              value={other ? [OTHER] : value ? [value] : []}
              onChange={([next]) => {
                setOtherMode(next === OTHER)
                field.onChange(next === OTHER ? '' : next)
              }}
              onBlur={field.onBlur}
              disabled={disabled}
              invalid={control.invalid}
              required={required}
              describedBy={control.describedBy}
              placeholder={placeholder}
            />
          ) : (
            <select
              id={control.id}
              ref={field.ref}
              name={field.name}
              aria-describedby={control.describedBy}
              aria-invalid={control.invalid || undefined}
              aria-required={required || undefined}
              disabled={disabled}
              value={other ? OTHER : value}
              onChange={(event) => {
                const next = event.target.value
                setOtherMode(next === OTHER)
                field.onChange(next === OTHER ? '' : next || undefined)
              }}
              onBlur={field.onBlur}
              className={cn(NATIVE_INPUT, 'max-w-md')}
            >
              <option value="">{placeholder ?? t('formBuilder.choose')}</option>
              {options.map((option) => (
                <option key={option.value} value={option.value}>
                  {option.label}
                </option>
              ))}
              {allowOther && <option value={OTHER}>{otherLabel}</option>}
            </select>
          )}
          {other && (
            <OtherInput
              id={controlId(idPrefix, `${path}-other`)}
              label={otherLabel}
              value={isOption ? '' : value}
              onChange={(text) => field.onChange(text)}
              disabled={disabled}
              describedBy={control.describedBy}
              invalid={control.invalid}
            />
          )}
        </div>
      )}
    </FieldShell>
  )
}

export function RadioField(props: FieldProps) {
  const { path, schema, label, description, help, required, disabled } = props
  const t = useT()
  const { form, idPrefix } = useFormRuntime()
  const { field } = useController({ name: path })
  const options = useOptions(props)
  const allowOther = schema['x-cms']?.allowOther === true
  const value = typeof field.value === 'string' ? field.value : undefined
  const isOption = options.some((option) => option.value === value)
  const [otherMode, setOtherMode] = useState(allowOther && !!value && !isOption)
  const other = allowOther && (otherMode || (!!value && !isOption))
  const otherLabel = otherLabelOf(props, form.locale, t('formBuilder.otherChoice'))
  const name = controlId(idPrefix, path)
  const choices = [...options.map((option) => ({ value: option.value, label: option.label })), ...(allowOther ? [{ value: OTHER, label: otherLabel }] : [])]
  return (
    <FieldShell path={path} label={label} description={description} help={help} required={required} disabled={disabled} group>
      {(control) => (
        <div className="flex flex-col gap-2.5">
          {choices.map((option, index) => {
            const id = index === 0 ? control.id : `${name}-${index}`
            const checked = option.value === OTHER ? other : !other && value === option.value
            return (
              <div key={option.value} className="flex items-center gap-3">
                <input
                  id={id}
                  ref={index === 0 ? field.ref : undefined}
                  type="radio"
                  name={name}
                  value={option.value}
                  checked={checked}
                  disabled={disabled}
                  aria-invalid={control.invalid || undefined}
                  onChange={() => {
                    setOtherMode(option.value === OTHER)
                    field.onChange(option.value === OTHER ? '' : option.value)
                  }}
                  onBlur={field.onBlur}
                  className="size-5 shrink-0 cursor-pointer accent-primary disabled:cursor-not-allowed"
                />
                <label htmlFor={id} className="cursor-pointer text-sm leading-6">
                  {option.label}
                </label>
              </div>
            )
          })}
          {other && (
            <OtherInput
              id={`${name}-other`}
              label={otherLabel}
              value={isOption ? '' : (value ?? '')}
              onChange={(text) => field.onChange(text)}
              disabled={disabled}
              describedBy={control.describedBy}
              invalid={control.invalid}
            />
          )}
        </div>
      )}
    </FieldShell>
  )
}

export function CheckboxesField(props: FieldProps) {
  const { path, schema, label, description, help, required, disabled } = props
  const t = useT()
  const { form, idPrefix } = useFormRuntime()
  const { field } = useController({ name: path })
  const options = useOptions(props)
  const allowOther = (schema.items?.anyOf ?? []).length > 0 || schema['x-cms']?.allowOther === true
  const values = Array.isArray(field.value) ? (field.value as string[]) : []
  const known = new Set(options.map((option) => option.value))
  const otherValue = values.find((item) => !known.has(item))
  const [otherMode, setOtherMode] = useState(otherValue !== undefined)
  const otherLabel = otherLabelOf(props, form.locale, t('formBuilder.otherChoice'))
  const name = controlId(idPrefix, path)
  const searchable = schema['x-cms']?.searchable === true && props.type === 'multiSelect'
  const set = (next: string[]) => field.onChange(next.length ? next : undefined)

  if (searchable) {
    return (
      <FieldShell path={path} label={label} description={description} help={help} required={required} disabled={disabled}>
        {(control) => (
          <Combobox
            id={control.id}
            label={label}
            buttonRef={field.ref}
            multiple
            options={options}
            value={values}
            onChange={set}
            onBlur={field.onBlur}
            disabled={disabled}
            invalid={control.invalid}
            required={required}
            describedBy={control.describedBy}
          />
        )}
      </FieldShell>
    )
  }

  return (
    <FieldShell path={path} label={label} description={description} help={help} required={required} disabled={disabled} group>
      {(control) => (
        <div className="flex flex-col gap-2.5">
          {options.map((option, index) => {
            const id = index === 0 ? control.id : `${name}-${index}`
            return (
              <div key={option.value} className="flex items-center gap-3">
                <input
                  id={id}
                  ref={index === 0 ? field.ref : undefined}
                  type="checkbox"
                  value={option.value}
                  checked={values.includes(option.value)}
                  disabled={disabled}
                  aria-invalid={control.invalid || undefined}
                  onChange={(event) => set(event.target.checked ? [...values, option.value] : values.filter((item) => item !== option.value))}
                  onBlur={field.onBlur}
                  className="size-5 shrink-0 cursor-pointer rounded accent-primary disabled:cursor-not-allowed"
                />
                <label htmlFor={id} className="cursor-pointer text-sm leading-6">
                  {option.label}
                </label>
              </div>
            )
          })}
          {allowOther && (
            <>
              <div className="flex items-center gap-3">
                <input
                  id={`${name}-other-choice`}
                  type="checkbox"
                  checked={otherMode || otherValue !== undefined}
                  disabled={disabled}
                  onChange={(event) => {
                    setOtherMode(event.target.checked)
                    if (!event.target.checked) set(values.filter((item) => known.has(item)))
                  }}
                  className="size-5 shrink-0 cursor-pointer rounded accent-primary"
                />
                <label htmlFor={`${name}-other-choice`} className="cursor-pointer text-sm leading-6">
                  {otherLabel}
                </label>
              </div>
              {(otherMode || otherValue !== undefined) && (
                <OtherInput
                  id={`${name}-other`}
                  label={otherLabel}
                  value={otherValue ?? ''}
                  onChange={(text) => set([...values.filter((item) => known.has(item)), ...(text ? [text] : [])])}
                  disabled={disabled}
                  describedBy={control.describedBy}
                  invalid={control.invalid}
                />
              )}
            </>
          )}
        </div>
      )}
    </FieldShell>
  )
}

export function YesNoField(props: FieldProps) {
  const { path, schema, label, description, help, required, disabled } = props
  const { form, idPrefix } = useFormRuntime()
  const { field } = useController({ name: path })
  const name = controlId(idPrefix, path)
  const choices = [
    { value: true, label: textOf(schema['x-cms']?.yesLabel) ?? defaultText('yes', form.locale) },
    { value: false, label: textOf(schema['x-cms']?.noLabel) ?? defaultText('no', form.locale) },
  ]
  return (
    <FieldShell path={path} label={label} description={description} help={help} required={required} disabled={disabled} group>
      {(control) => (
        <div className="flex gap-2">
          {choices.map((choice, index) => {
            const id = index === 0 ? control.id : `${name}-no`
            return (
              <label
                key={String(choice.value)}
                htmlFor={id}
                className={cn(
                  'flex h-11 min-w-24 cursor-pointer items-center justify-center rounded-lg border border-input bg-card px-5 text-sm font-medium transition-colors hover:border-foreground/30 has-[:checked]:border-primary has-[:checked]:bg-primary has-[:checked]:text-primary-foreground has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-ring has-[:focus-visible]:ring-offset-2',
                  disabled && 'cursor-not-allowed opacity-50',
                )}
              >
                <input
                  id={id}
                  ref={index === 0 ? field.ref : undefined}
                  type="radio"
                  name={name}
                  className="sr-only"
                  checked={field.value === choice.value}
                  disabled={disabled}
                  aria-invalid={control.invalid || undefined}
                  onChange={() => field.onChange(choice.value)}
                  onBlur={field.onBlur}
                />
                {choice.label}
              </label>
            )
          })}
        </div>
      )}
    </FieldShell>
  )
}

export function ImageChoiceField(props: FieldProps) {
  const { path, label, description, help, required, disabled } = props
  const { idPrefix } = useFormRuntime()
  const { field } = useController({ name: path })
  const options = useOptions(props)
  const name = controlId(idPrefix, path)
  return (
    <FieldShell path={path} label={label} description={description} help={help} required={required} disabled={disabled} group>
      {(control) => (
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
          {options.map((option, index) => {
            const id = index === 0 ? control.id : `${name}-${index}`
            return (
              <label
                key={option.value}
                htmlFor={id}
                className={cn(
                  'flex cursor-pointer flex-col overflow-hidden rounded-xl border-2 border-input bg-card transition-colors hover:border-foreground/30 has-[:checked]:border-primary has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-ring has-[:focus-visible]:ring-offset-2',
                  disabled && 'cursor-not-allowed opacity-50',
                )}
              >
                <input
                  id={id}
                  ref={index === 0 ? field.ref : undefined}
                  type="radio"
                  name={name}
                  className="sr-only"
                  checked={field.value === option.value}
                  disabled={disabled}
                  aria-invalid={control.invalid || undefined}
                  onChange={() => field.onChange(option.value)}
                  onBlur={field.onBlur}
                />
                {option.image ? (
                  <img src={normalizeStrapiUrl(option.image)} alt={option.alt ?? ''} loading="lazy" className="aspect-[4/3] w-full bg-muted object-cover" />
                ) : (
                  <span aria-hidden className="aspect-[4/3] w-full bg-muted" />
                )}
                <span className="px-3 py-2 text-sm font-medium">{option.label}</span>
              </label>
            )
          })}
        </div>
      )}
    </FieldShell>
  )
}

export function CollectionField(props: FieldProps) {
  const { path, fieldPath, label, description, help, placeholder, required, disabled } = props
  const t = useT()
  const { slug, form, token } = useFormRuntime()
  const { field } = useController({ name: path })
  const [query, setQuery] = useState('')
  const search = useDeferredValue(query.trim())
  const options = useQuery(formQueries.options(slug, fieldPath, form.locale, search || undefined, token))
  const [chosen, setChosen] = useState<{ value: string; label: string } | null>(null)
  const value = typeof field.value === 'string' ? field.value : ''
  const list = options.data ?? []
  // The chosen entry stays listed while another search shows other ones.
  const shown = chosen && !list.some((option) => option.value === chosen.value) ? [chosen, ...list] : list
  return (
    <FieldShell path={path} label={label} description={description} help={help} required={required} disabled={disabled}>
      {(control) => (
        <Combobox
          id={control.id}
          label={label}
          buttonRef={field.ref}
          options={shown}
          value={value ? [value] : []}
          onChange={([next]) => {
            setChosen(shown.find((option) => option.value === next) ?? null)
            field.onChange(next)
          }}
          onBlur={field.onBlur}
          onSearch={setQuery}
          loading={options.isPending}
          error={options.isError ? t('formBuilder.optionsError') : undefined}
          disabled={disabled}
          invalid={control.invalid}
          required={required}
          describedBy={control.describedBy}
          placeholder={placeholder}
        />
      )}
    </FieldShell>
  )
}
