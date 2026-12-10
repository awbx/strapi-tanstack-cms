import { Check } from 'lucide-react'
import type { FieldPath, FieldValues } from 'react-hook-form'

import { FormControl, FormDescription, FormField, FormItem, FormMessage } from '@/components/ui/form'
import { cn } from '@/lib/utils'

import { type BaseFieldProps, FieldLabel } from './field-label'

export interface ChoiceOption {
  value: string
  label: string
}

type ChoiceChipsFieldProps<TFieldValues extends FieldValues, TName extends FieldPath<TFieldValues>> = BaseFieldProps<
  TFieldValues,
  TName
> & {
  options: readonly ChoiceOption[]
  hidden?: boolean
}

/**
 * A string[] picked from a short, fixed list: one toggle chip per option
 * (`aria-pressed`), in a labelled group. For free-form values use TagsField.
 */
export function ChoiceChipsField<TFieldValues extends FieldValues = FieldValues, TName extends FieldPath<TFieldValues> = FieldPath<TFieldValues>>({
  name,
  control,
  rules,
  shouldUnregister,
  disabled,
  hidden,
  label,
  description,
  options,
}: ChoiceChipsFieldProps<TFieldValues, TName>) {
  return (
    <FormField
      control={control}
      name={name}
      rules={rules}
      shouldUnregister={shouldUnregister}
      disabled={disabled}
      render={({ field }) => {
        const selected: string[] = Array.isArray(field.value) ? (field.value as string[]) : []
        const toggle = (value: string) =>
          field.onChange(selected.includes(value) ? selected.filter((other) => other !== value) : [...selected, value])
        return (
          <FormItem className={cn(hidden && 'hidden')}>
            <FieldLabel label={label} />
            <FormControl>
              <div role="group" aria-label={label} ref={field.ref} tabIndex={-1} className="flex flex-wrap gap-2 focus-visible:outline-none">
                {options.map((option) => {
                  const pressed = selected.includes(option.value)
                  return (
                    <button
                      key={option.value}
                      type="button"
                      aria-pressed={pressed}
                      disabled={field.disabled}
                      onClick={() => toggle(option.value)}
                      onBlur={field.onBlur}
                      className={cn(
                        'focus-visible:ring-ring inline-flex h-10 items-center gap-1.5 rounded-full border px-4 text-sm font-medium transition-colors focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:outline-none disabled:opacity-50',
                        pressed
                          ? 'border-primary bg-primary/10 text-primary'
                          : 'bg-card text-foreground hover:border-primary/40 hover:bg-accent/50',
                      )}
                    >
                      {pressed && <Check aria-hidden className="size-3.5" />}
                      {option.label}
                    </button>
                  )
                })}
              </div>
            </FormControl>
            {description && <FormDescription>{description}</FormDescription>}
            <FormMessage />
          </FormItem>
        )
      }}
    />
  )
}
