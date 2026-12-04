import type { ComponentProps } from 'react'
import type { FieldPath, FieldValues } from 'react-hook-form'

import { FormControl, FormDescription, FormField, FormItem, FormMessage } from '@/components/ui/form'
import { Switch } from '@/components/ui/switch'
import { cn } from '@/lib/utils'

import { type BaseFieldProps, FieldLabel } from './field-label'

type SwitchFieldProps<TFieldValues extends FieldValues, TName extends FieldPath<TFieldValues>> = Omit<
  ComponentProps<typeof Switch>,
  'name' | 'checked' | 'defaultChecked' | 'onCheckedChange'
> &
  BaseFieldProps<TFieldValues, TName>

export function SwitchField<TFieldValues extends FieldValues = FieldValues, TName extends FieldPath<TFieldValues> = FieldPath<TFieldValues>>({
  name,
  control,
  rules,
  shouldUnregister,
  disabled,
  hidden,
  label,
  description,
  ...props
}: SwitchFieldProps<TFieldValues, TName>) {
  return (
    <FormField
      control={control}
      name={name}
      rules={rules}
      shouldUnregister={shouldUnregister}
      disabled={disabled}
      render={({ field }) => (
        <FormItem className={cn('flex flex-row items-center justify-between gap-4 rounded-lg border p-3', hidden && 'hidden')}>
          <div className="space-y-0.5">
            <FieldLabel label={label} required={props.required} />
            {description && <FormDescription>{description}</FormDescription>}
            <FormMessage />
          </div>
          <FormControl>
            <Switch
              {...props}
              name={field.name}
              ref={field.ref}
              disabled={field.disabled}
              checked={Boolean(field.value)}
              onCheckedChange={field.onChange}
              onBlur={field.onBlur}
            />
          </FormControl>
        </FormItem>
      )}
    />
  )
}
