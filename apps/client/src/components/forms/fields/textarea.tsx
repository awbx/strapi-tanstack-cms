import type { ComponentProps } from 'react'
import type { FieldPath, FieldValues } from 'react-hook-form'

import { FormControl, FormDescription, FormField, FormItem, FormMessage } from '@/components/ui/form'
import { Textarea } from '@/components/ui/textarea'
import { cn } from '@/lib/utils'

import { type BaseFieldProps, FieldLabel } from './field-label'

type TextareaFieldProps<TFieldValues extends FieldValues, TName extends FieldPath<TFieldValues>> = Omit<
  ComponentProps<typeof Textarea>,
  'name' | 'value' | 'defaultValue'
> &
  BaseFieldProps<TFieldValues, TName>

export function TextareaField<
  TFieldValues extends FieldValues = FieldValues,
  TName extends FieldPath<TFieldValues> = FieldPath<TFieldValues>,
>({ name, control, rules, shouldUnregister, disabled, hidden, label, description, className, ...props }: TextareaFieldProps<TFieldValues, TName>) {
  return (
    <FormField
      control={control}
      name={name}
      rules={rules}
      shouldUnregister={shouldUnregister}
      disabled={disabled}
      render={({ field }) => (
        <FormItem className={cn(hidden && 'hidden')}>
          <FieldLabel label={label} required={props.required} />
          <FormControl>
            <Textarea className={cn('bg-card aria-invalid:border-destructive w-full', className)} {...props} {...field} value={field.value ?? ''} />
          </FormControl>
          {description && <FormDescription>{description}</FormDescription>}
          <FormMessage />
        </FormItem>
      )}
    />
  )
}
