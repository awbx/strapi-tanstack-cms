/*
 * The few fields the request form needs beyond components/forms/fields:
 * radio cards, a native select (best on phones, filters cleanly), a tag
 * picker and the repeatable equipment lines.
 */
import { CalendarDays, Check, Package, Plus, Presentation, Trash2 } from 'lucide-react'
import type { ComponentProps } from 'react'
import { type Control, type FieldPath, type FieldValues, useFieldArray, useWatch } from 'react-hook-form'

import { type BaseFieldProps, FieldLabel } from '@/components/forms/fields/field-label'
import { NumberField } from '@/components/forms/fields/number'
import { TextField } from '@/components/forms/fields/text'
import { Button } from '@/components/ui/button'
import { FormControl, FormDescription, FormField, FormItem, FormMessage } from '@/components/ui/form'
import { cn } from '@/lib/utils'

import type { DetailsForm } from '../schemas'
import { kindLabel, REQUEST_KINDS } from '../status'
import type { Equipment, RequestKind } from '@cms/strapi-schemas/workflow-example'
import { useT } from '@/lib/i18n/use-t'

const KIND_ICONS: Record<RequestKind, typeof Package> = { room: Presentation, equipment: Package, event: CalendarDays }

/** What the request is for, as three radio cards. */
export function KindField<T extends FieldValues, N extends FieldPath<T>>({ control, name, label }: BaseFieldProps<T, N>) {
  const t = useT()
  return (
    <FormField
      control={control}
      name={name}
      render={({ field }) => (
        <FormItem className="md:col-span-2">
          <FormControl>
          <fieldset>
            <legend className="mb-3 text-sm font-medium">
              {label}
              <span className="text-destructive" aria-hidden>
                {' '}
                *
              </span>
            </legend>
            <div className="grid gap-3 sm:grid-cols-3">
              {REQUEST_KINDS.map((kind) => {
                const Icon = KIND_ICONS[kind]
                const checked = field.value === kind
                return (
                  <label
                    key={kind}
                    className={cn(
                      'bg-card has-focus-visible:ring-ring relative flex cursor-pointer flex-col gap-2 rounded-xl border p-4 transition-colors has-focus-visible:ring-2',
                      checked ? 'border-primary bg-primary/5' : 'hover:border-foreground/30',
                    )}
                  >
                    <input
                      type="radio"
                      className="sr-only"
                      name={field.name}
                      value={kind}
                      checked={checked}
                      onChange={() => field.onChange(kind)}
                      onBlur={field.onBlur}
                      ref={checked || (!field.value && kind === 'room') ? field.ref : undefined}
                    />
                    <span className="flex items-center justify-between">
                      <span
                        aria-hidden
                        className={cn('flex size-9 items-center justify-center rounded-full', checked ? 'bg-primary text-primary-foreground' : 'bg-muted')}
                      >
                        <Icon className="size-4" />
                      </span>
                      {checked && <Check aria-hidden className="text-primary size-4" />}
                    </span>
                    <span className="font-medium">{kindLabel(t, kind)}</span>
                    <span className="text-muted-foreground text-sm text-pretty">{t(`requests.kindHint.${kind}`)}</span>
                  </label>
                )
              })}
            </div>
          </fieldset>
          </FormControl>
          <FormMessage />
        </FormItem>
      )}
    />
  )
}

export interface NativeOption {
  value: string
  label: string
  disabled?: boolean
}

type NativeSelectFieldProps<T extends FieldValues, N extends FieldPath<T>> = BaseFieldProps<T, N> &
  Omit<ComponentProps<'select'>, 'name' | 'value' | 'defaultValue'> & {
    placeholder: string
    options: readonly NativeOption[]
    onValueChange?: (value: string) => void
  }

/** A native <select>: the phone's own picker, and simple to filter (site → location). */
export function NativeSelectField<T extends FieldValues, N extends FieldPath<T>>({
  control,
  name,
  label,
  description,
  placeholder,
  options,
  onValueChange,
  className,
  required,
  disabled,
  ...props
}: NativeSelectFieldProps<T, N>) {
  return (
    <FormField
      control={control}
      name={name}
      disabled={disabled}
      render={({ field }) => (
        <FormItem>
          <FieldLabel label={label} required={required} />
          <FormControl>
            <select
              {...props}
              {...field}
              value={field.value ?? ''}
              onChange={(event) => {
                field.onChange(event.target.value)
                onValueChange?.(event.target.value)
              }}
              className={cn(
                'bg-card border-input focus-visible:ring-ring aria-invalid:border-destructive h-11 w-full rounded-md border px-3 text-sm shadow-xs focus-visible:ring-2 focus-visible:outline-none disabled:cursor-not-allowed disabled:opacity-50',
                className,
              )}
            >
              <option value="">{placeholder}</option>
              {options.map((option) => (
                <option key={option.value} value={option.value} disabled={option.disabled}>
                  {option.label}
                </option>
              ))}
            </select>
          </FormControl>
          {description && <FormDescription>{description}</FormDescription>}
          <FormMessage />
        </FormItem>
      )}
    />
  )
}

/** A multi-select of known values as toggle chips (aria-pressed). */
export function TagPickerField<T extends FieldValues, N extends FieldPath<T>>({
  control,
  name,
  label,
  description,
  options,
}: BaseFieldProps<T, N> & { options: readonly NativeOption[] }) {
  const t = useT()
  return (
    <FormField
      control={control}
      name={name}
      render={({ field }) => {
        const selected: string[] = Array.isArray(field.value) ? (field.value as string[]) : []
        const toggle = (value: string) =>
          field.onChange(selected.includes(value) ? selected.filter((other) => other !== value) : [...selected, value])
        return (
          <FormItem className="md:col-span-2">
            <div role="group" aria-label={label}>
              <p className="mb-2 text-sm font-medium">{label}</p>
              {options.length === 0 ? (
                <p className="text-muted-foreground text-sm">{t('requests.form.noTags')}</p>
              ) : (
                <div className="flex flex-wrap gap-2">
                  {options.map((option) => {
                    const pressed = selected.includes(option.value)
                    return (
                      <button
                        key={option.value}
                        type="button"
                        aria-pressed={pressed}
                        onClick={() => toggle(option.value)}
                        className={cn(
                          'focus-visible:ring-ring inline-flex h-9 items-center gap-1.5 rounded-full border px-3.5 text-sm transition-colors focus-visible:ring-2 focus-visible:outline-none',
                          pressed ? 'border-primary bg-primary text-primary-foreground' : 'bg-card hover:border-foreground/30',
                        )}
                      >
                        {pressed && <Check aria-hidden className="size-3.5" />}
                        {option.label}
                      </button>
                    )
                  })}
                </div>
              )}
            </div>
            {description && <FormDescription>{description}</FormDescription>}
            <FormMessage />
          </FormItem>
        )
      }}
    />
  )
}

/** Equipment lines (a repeatable component in Strapi): equipment, quantity within stock, a note. */
export function ItemsField({ control, equipment }: { control: Control<DetailsForm>; equipment: readonly Equipment[] }) {
  const { fields, append, remove } = useFieldArray({ control, name: 'items' })
  const items = useWatch({ control, name: 'items' })
  const byId = new Map(equipment.map((entry) => [entry.documentId, entry]))
  const t = useT()

  return (
    <FormField
      control={control}
      name="items"
      render={() => (
        <FormItem className="md:col-span-2">
          <fieldset className="space-y-3">
            <legend className="mb-1 text-sm font-medium">
              {t('requests.form.equipment')}
              <span className="text-destructive" aria-hidden>
                {' '}*
              </span>
            </legend>
            {fields.length === 0 && (
              <p className="text-muted-foreground rounded-xl border border-dashed px-4 py-5 text-center text-sm">{t('requests.form.noItems')}</p>
            )}
            <ol className="space-y-3">
              {fields.map((row, index) => {
                const chosen = byId.get(items?.[index]?.equipment ?? '')
                return (
                  <li key={row.id} className="bg-muted/40 grid gap-3 rounded-xl border p-3 sm:grid-cols-[1fr_7rem_auto] sm:items-start sm:p-4">
                    <NativeSelectField
                      control={control}
                      name={`items.${index}.equipment`}
                      label={t('requests.form.item', { n: index + 1 })}
                      placeholder={t('requests.form.itemPlaceholder')}
                      required
                      description={chosen ? t('requests.form.inStock', { stock: chosen.stock, sku: chosen.sku }) : undefined}
                      options={equipment.map((entry) => ({
                        value: entry.documentId,
                        label: t('requests.form.option', { name: entry.name, stock: entry.stock }),
                        disabled: entry.stock === 0,
                      }))}
                    />
                    <NumberField control={control} name={`items.${index}.quantity`} label={t('requests.form.quantity')} min={1} max={chosen?.stock ?? 50} required />
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon"
                      className="text-muted-foreground hover:text-destructive self-end sm:mt-7 sm:self-start"
                      aria-label={t('requests.form.removeItem', { n: index + 1 })}
                      onClick={() => remove(index)}
                    >
                      <Trash2 aria-hidden />
                    </Button>
                    <div className="sm:col-span-3">
                      <TextField control={control} name={`items.${index}.note`} label={t('requests.form.note')} placeholder={t('requests.form.notePlaceholder')} />
                    </div>
                  </li>
                )
              })}
            </ol>
            <Button type="button" variant="outline" size="sm" onClick={() => append({ equipment: '', quantity: 1, note: '' })} disabled={fields.length >= 20}>
              <Plus aria-hidden />
              {t('requests.form.addItem')}
            </Button>
          </fieldset>
          <FormMessage />
        </FormItem>
      )}
    />
  )
}
