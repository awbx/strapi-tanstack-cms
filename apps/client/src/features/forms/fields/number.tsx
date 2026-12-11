/**
 * Numbers: number, currency, percentage, slider, rating (stars), scale and
 * NPS, and calculated values (read-only, recomputed as the answers change).
 */
import { readPath } from '@cms/forms'
import { Star } from 'lucide-react'
import { useController } from 'react-hook-form'

import { Input } from '@/components/ui/input'
import { useT } from '@/lib/i18n/use-t'
import { cn } from '@/lib/utils'

import { useFormRuntime } from '../context'
import { FieldShell } from '../field-shell'
import { textOf, type FieldProps } from './types'

const toNumber = (raw: string): number | undefined => {
  if (raw.trim() === '') return undefined
  const number = Number(raw.replace(',', '.'))
  return Number.isFinite(number) ? number : undefined
}

/** The currency's symbol in the locale (`€`, `$`). */
export function currencySymbol(code: string, locale: string) {
  try {
    return new Intl.NumberFormat(locale, { style: 'currency', currency: code }).formatToParts(0).find((part) => part.type === 'currency')?.value ?? code
  } catch {
    return code
  }
}

export function NumberField(props: FieldProps) {
  const { path, type, schema, label, description, help, placeholder, required, disabled } = props
  const { form } = useFormRuntime()
  const { field } = useController({ name: path })
  const integer = schema.type === 'integer'
  const step = schema.multipleOf ?? (integer ? 1 : type === 'currency' ? 0.01 : 'any')
  const affix = type === 'currency' ? currencySymbol(textOf(schema['x-cms']?.currency) ?? 'EUR', form.locale) : type === 'percentage' ? '%' : undefined
  return (
    <FieldShell path={path} label={label} description={description} help={help} required={required} disabled={disabled}>
      {(control) => (
        <div className="relative max-w-xs">
          <Input
            id={control.id}
            aria-describedby={control.describedBy}
            aria-invalid={control.invalid || undefined}
            aria-required={required || undefined}
            disabled={disabled}
            name={field.name}
            ref={field.ref}
            type="number"
            inputMode={integer ? 'numeric' : 'decimal'}
            step={step}
            min={schema.minimum}
            max={schema.maximum}
            placeholder={placeholder}
            value={typeof field.value === 'number' ? field.value : ''}
            onChange={(event) => field.onChange(toNumber(event.target.value))}
            onBlur={field.onBlur}
            className={cn('h-11 tabular-nums', affix && 'pe-10')}
          />
          {affix && (
            <span aria-hidden className="pointer-events-none absolute inset-y-0 end-3 flex items-center text-sm text-muted-foreground">
              {affix}
            </span>
          )}
        </div>
      )}
    </FieldShell>
  )
}

export function SliderField(props: FieldProps) {
  const { path, schema, label, description, help, required, disabled } = props
  const { field } = useController({ name: path })
  const min = schema.minimum ?? 0
  const max = schema.maximum ?? 100
  const value = typeof field.value === 'number' ? field.value : min
  const minLabel = textOf(schema['x-cms']?.minLabel)
  const maxLabel = textOf(schema['x-cms']?.maxLabel)
  return (
    <FieldShell path={path} label={label} description={description} help={help} required={required} disabled={disabled}>
      {(control) => (
        <div className="flex flex-col gap-2">
          <div className="flex items-center gap-4">
            <input
              id={control.id}
              type="range"
              aria-describedby={control.describedBy}
              aria-invalid={control.invalid || undefined}
              aria-valuetext={String(value)}
              disabled={disabled}
              name={field.name}
              ref={field.ref}
              min={min}
              max={max}
              step={schema.multipleOf ?? 1}
              value={value}
              onChange={(event) => field.onChange(Number(event.target.value))}
              onBlur={field.onBlur}
              className="h-2 w-full cursor-pointer accent-primary disabled:cursor-not-allowed"
            />
            <output htmlFor={control.id} className="w-12 text-end text-sm font-semibold tabular-nums">
              {value}
            </output>
          </div>
          {(minLabel || maxLabel) && (
            <div aria-hidden className="flex justify-between text-xs text-muted-foreground">
              <span>{minLabel}</span>
              <span>{maxLabel}</span>
            </div>
          )}
        </div>
      )}
    </FieldShell>
  )
}

export function RatingField(props: FieldProps) {
  const { path, schema, label, description, help, required, disabled } = props
  const t = useT()
  const { field } = useController({ name: path })
  const min = schema.minimum ?? 1
  const max = schema.maximum ?? 5
  const value = typeof field.value === 'number' ? field.value : undefined
  const values = Array.from({ length: max - min + 1 }, (_, index) => min + index)
  return (
    <FieldShell path={path} label={label} description={description} help={help} required={required} disabled={disabled} group>
      {(control) => (
        <div className="flex gap-1" role="radiogroup" aria-required={required || undefined} aria-invalid={control.invalid || undefined}>
          {values.map((option, index) => (
            <label key={option} className={cn('group relative cursor-pointer rounded-md p-1 has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-ring', disabled && 'cursor-not-allowed opacity-50')}>
              <input
                id={index === 0 ? control.id : undefined}
                ref={index === 0 ? field.ref : undefined}
                type="radio"
                className="sr-only"
                name={field.name}
                value={option}
                checked={value === option}
                disabled={disabled}
                onChange={() => field.onChange(option)}
                onBlur={field.onBlur}
              />
              <Star aria-hidden className={cn('size-8 transition-colors', value !== undefined && option <= value ? 'fill-amber-400 text-amber-500' : 'text-muted-foreground')} />
              <span className="sr-only">{t('formBuilder.ratingValue', { count: option })}</span>
            </label>
          ))}
        </div>
      )}
    </FieldShell>
  )
}

export function ScaleField(props: FieldProps) {
  const { path, schema, label, description, help, required, disabled } = props
  const t = useT()
  const { field } = useController({ name: path })
  const nps = schema['x-cms']?.nps === true
  const min = schema.minimum ?? (nps ? 0 : 1)
  const max = schema.maximum ?? (nps ? 10 : 5)
  const value = typeof field.value === 'number' ? field.value : undefined
  const minLabel = textOf(schema['x-cms']?.minLabel) ?? (nps ? t('formBuilder.npsLow') : undefined)
  const maxLabel = textOf(schema['x-cms']?.maxLabel) ?? (nps ? t('formBuilder.npsHigh') : undefined)
  const values = Array.from({ length: Math.max(0, max - min + 1) }, (_, index) => min + index)
  return (
    <FieldShell path={path} label={label} description={description} help={help} required={required} disabled={disabled} group>
      {(control) => (
        <div className="flex flex-col gap-2">
          <div className="flex flex-wrap gap-1.5" role="radiogroup" aria-required={required || undefined} aria-invalid={control.invalid || undefined}>
            {values.map((option, index) => (
              <label
                key={option}
                className={cn(
                  'flex size-11 cursor-pointer items-center justify-center rounded-lg border border-input bg-card text-sm font-medium tabular-nums transition-colors hover:border-foreground/30 has-[:checked]:border-primary has-[:checked]:bg-primary has-[:checked]:text-primary-foreground has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-ring has-[:focus-visible]:ring-offset-2',
                  disabled && 'cursor-not-allowed opacity-50',
                )}
              >
                <input
                  id={index === 0 ? control.id : undefined}
                  ref={index === 0 ? field.ref : undefined}
                  type="radio"
                  className="sr-only"
                  name={field.name}
                  value={option}
                  checked={value === option}
                  disabled={disabled}
                  onChange={() => field.onChange(option)}
                  onBlur={field.onBlur}
                />
                {option}
                {option === min && minLabel && <span className="sr-only">, {minLabel}</span>}
                {option === max && maxLabel && <span className="sr-only">, {maxLabel}</span>}
              </label>
            ))}
          </div>
          {(minLabel || maxLabel) && (
            <div aria-hidden className="flex max-w-[34rem] justify-between gap-4 text-xs text-muted-foreground">
              <span>{minLabel}</span>
              <span className="text-end">{maxLabel}</span>
            </div>
          )}
        </div>
      )}
    </FieldShell>
  )
}

/** A calculated value as the form wants it shown. */
export function formatCalculated(value: unknown, display: string | undefined, locale: string, currency = 'EUR'): string {
  if (value === undefined || value === null || value === '') return '—'
  if (typeof value !== 'number') return String(value)
  try {
    if (display === 'currency') return new Intl.NumberFormat(locale, { style: 'currency', currency }).format(value)
    if (display === 'percentage') return new Intl.NumberFormat(locale, { style: 'percent', maximumFractionDigits: 2 }).format(value / 100)
    return new Intl.NumberFormat(locale, { maximumFractionDigits: 4 }).format(value)
  } catch {
    return String(value)
  }
}

export function CalculatedField(props: FieldProps) {
  const { path, schema, label, description, help } = props
  const { form, live, idPrefix } = useFormRuntime()
  const value = readPath(live.data, path.split('.'))
  const ext = schema['x-cms'] ?? {}
  const id = `${idPrefix}-${path.replace(/[^A-Za-z0-9_-]/g, '-')}`
  return (
    <div className="flex flex-col gap-1" data-field={path}>
      <span id={`${id}-label`} className="text-sm font-medium leading-6">
        {label}
      </span>
      {description && <p className="text-sm text-muted-foreground">{description}</p>}
      <output id={id} aria-labelledby={`${id}-label`} aria-live="polite" className="text-2xl font-semibold tabular-nums" data-calculated={path}>
        {formatCalculated(value, textOf(ext.display), form.locale, textOf(ext.currency) ?? 'EUR')}
      </output>
      {help && <p className="text-sm text-muted-foreground">{help}</p>}
    </div>
  )
}
