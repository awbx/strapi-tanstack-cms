/**
 * Dates and times, with the browser's own pickers (accessible, localized,
 * mobile-friendly): date, time, date and time (stored in UTC), a date
 * range, and a duration (hours and minutes, stored as ISO 8601 `PT1H30M`).
 */
import { resolveDateLimit, type JsonSchema } from '@cms/forms'
import { useController } from 'react-hook-form'

import { useT } from '@/lib/i18n/use-t'
import { cn } from '@/lib/utils'

import { controlId, useFormRuntime } from '../context'
import { FieldShell, PartError, partDescribedBy } from '../field-shell'
import { NATIVE_INPUT, textOf, type FieldProps } from './types'

const TYPES = { date: 'date', time: 'time', datetime: 'datetime-local' } as const

/** The browser picker's bounds from the field's date limits (`x-cms.minDate` / `maxDate`; the check itself is `validateSubmission`'s). */
export function dateBounds(schema: JsonSchema, kind: 'date' | 'datetime-local' | 'time'): { min?: string; max?: string } {
  if (kind === 'time') return {}
  const suffix = kind === 'datetime-local' ? ['T00:00', 'T23:59'] : ['', '']
  const min = resolveDateLimit(schema['x-cms']?.minDate)
  const max = resolveDateLimit(schema['x-cms']?.maxDate)
  return { ...(min ? { min: `${min}${suffix[0]}` } : {}), ...(max ? { max: `${max}${suffix[1]}` } : {}) }
}

const pad = (n: number) => String(n).padStart(2, '0')

/** `2026-12-31T14:30:00Z` → the `datetime-local` value in the visitor's time zone. */
export function isoToLocalInput(value: unknown): string {
  if (typeof value !== 'string' || !value) return ''
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return ''
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`
}

/** A `datetime-local` value (visitor's time zone) → ISO in UTC, seconds kept. */
export function localInputToIso(value: string): string | undefined {
  if (!value) return undefined
  const date = new Date(value)
  return Number.isNaN(date.getTime()) ? undefined : date.toISOString().replace(/\.\d{3}Z$/, 'Z')
}

export function DateField(props: FieldProps) {
  const { path, type, schema, label, description, help, required, disabled } = props
  const { field } = useController({ name: path })
  const kind = TYPES[type as keyof typeof TYPES] ?? 'date'
  const value = kind === 'datetime-local' ? isoToLocalInput(field.value) : kind === 'time' && typeof field.value === 'string' ? field.value.slice(0, 5) : typeof field.value === 'string' ? field.value : ''
  return (
    <FieldShell path={path} label={label} description={description} help={help} required={required} disabled={disabled}>
      {(control) => (
        <input
          id={control.id}
          type={kind}
          aria-describedby={control.describedBy}
          aria-invalid={control.invalid || undefined}
          aria-required={required || undefined}
          disabled={disabled}
          name={field.name}
          ref={field.ref}
          min={dateBounds(schema, kind).min ?? textOf(schema.formatMinimum)}
          max={dateBounds(schema, kind).max ?? textOf(schema.formatMaximum)}
          value={value}
          onChange={(event) => {
            const raw = event.target.value
            if (kind === 'datetime-local') field.onChange(localInputToIso(raw))
            else if (kind === 'time') field.onChange(raw ? `${raw.slice(0, 5)}:00` : undefined)
            else field.onChange(raw || undefined)
          }}
          onBlur={field.onBlur}
          className={cn(NATIVE_INPUT, 'max-w-xs')}
        />
      )}
    </FieldShell>
  )
}

export function DateRangeField(props: FieldProps) {
  const { path, schema, label, description, help, required, disabled } = props
  const { form, idPrefix, errors } = useFormRuntime()
  const bounds = dateBounds(schema, 'date')
  const { field } = useController({ name: path })
  const value = (field.value && typeof field.value === 'object' ? field.value : {}) as { start?: string; end?: string }
  const parts = form.schema.$defs?.['cms.dateRange']?.properties ?? {}
  const set = (key: 'start' | 'end', raw: string) => field.onChange({ ...value, [key]: raw || undefined })
  return (
    <FieldShell path={path} label={label} description={description} help={help} required={required} disabled={disabled} group>
      {(control) => (
        <div className="grid gap-4 sm:grid-cols-2">
          {(['start', 'end'] as const).map((key) => {
            const part = `${path}.${key}`
            const id = key === 'start' ? control.id : controlId(idPrefix, part)
            return (
              <div key={key} className="flex flex-col gap-1.5">
                <label htmlFor={id} className="text-sm">
                  {textOf(parts[key]?.title) ?? key}
                </label>
                <input
                  id={id}
                  ref={key === 'start' ? field.ref : undefined}
                  type="date"
                  aria-describedby={partDescribedBy(idPrefix, errors, part)}
                  aria-invalid={errors[part] ? true : undefined}
                  aria-required={required || undefined}
                  disabled={disabled}
                  min={(key === 'end' ? value.start : undefined) ?? bounds.min}
                  max={bounds.max}
                  value={value[key] ?? ''}
                  onChange={(event) => set(key, event.target.value)}
                  onBlur={field.onBlur}
                  className={NATIVE_INPUT}
                />
                <PartError path={part} />
              </div>
            )
          })}
        </div>
      )}
    </FieldShell>
  )
}

/** `PT1H30M` → hours and minutes. */
export function parseDuration(value: unknown): { hours?: number; minutes?: number } {
  if (typeof value !== 'string') return {}
  const match = /^PT(?:(\d+)H)?(?:(\d+)M)?$/.exec(value)
  if (!match) return {}
  return { hours: match[1] ? Number(match[1]) : undefined, minutes: match[2] ? Number(match[2]) : undefined }
}

/** Hours and minutes → `PT1H30M` (undefined when both are empty). */
export function formatDuration(hours?: number, minutes?: number): string | undefined {
  const h = hours && hours > 0 ? Math.floor(hours) : 0
  const m = minutes && minutes > 0 ? Math.floor(minutes) : 0
  if (!h && !m) return hours === 0 || minutes === 0 ? 'PT0M' : undefined
  return `PT${h ? `${h}H` : ''}${m ? `${m}M` : ''}`
}

export function DurationField(props: FieldProps) {
  const { path, label, description, help, required, disabled } = props
  const t = useT()
  const { idPrefix } = useFormRuntime()
  const { field } = useController({ name: path })
  const { hours, minutes } = parseDuration(field.value)
  const read = (raw: string) => (raw === '' ? undefined : Math.max(0, Math.floor(Number(raw))))
  return (
    <FieldShell path={path} label={label} description={description} help={help} required={required} disabled={disabled} group>
      {(control) => (
        <div className="flex gap-4">
          {(
            [
              ['hours', hours, t('formBuilder.hours'), control.id, 999],
              ['minutes', minutes, t('formBuilder.minutes'), controlId(idPrefix, `${path}-minutes`), 59],
            ] as const
          ).map(([key, current, text, id, max]) => (
            <div key={key} className="flex w-28 flex-col gap-1.5">
              <label htmlFor={id} className="text-sm">
                {text}
              </label>
              <input
                id={id}
                ref={key === 'hours' ? field.ref : undefined}
                type="number"
                inputMode="numeric"
                min={0}
                max={max}
                aria-describedby={control.describedBy}
                aria-invalid={control.invalid || undefined}
                disabled={disabled}
                value={current ?? ''}
                onChange={(event) => {
                  const next = read(event.target.value)
                  field.onChange(key === 'hours' ? formatDuration(next, minutes) : formatDuration(hours, next))
                }}
                onBlur={field.onBlur}
                className={NATIVE_INPUT}
              />
            </div>
          ))}
        </div>
      )}
    </FieldShell>
  )
}
