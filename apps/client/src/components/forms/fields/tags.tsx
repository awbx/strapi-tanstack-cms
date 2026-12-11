import { X } from 'lucide-react'
import { type ComponentProps, useState } from 'react'
import type { FieldPath, FieldValues } from 'react-hook-form'

import { Badge } from '@/components/ui/badge'
import { FormControl, FormDescription, FormField, FormItem, FormMessage } from '@/components/ui/form'
import { Input } from '@/components/ui/input'
import { cn } from '@/lib/utils'

import { type BaseFieldProps, FieldLabel } from './field-label'
import { useT } from '@/lib/i18n/use-t'

type TagsFieldProps<TFieldValues extends FieldValues, TName extends FieldPath<TFieldValues>> = Omit<
  ComponentProps<typeof Input>,
  'name' | 'value' | 'defaultValue' | 'onChange'
> &
  BaseFieldProps<TFieldValues, TName> & {
    /** Drop duplicates (default). */
    unique?: boolean
  }

/** A string[]: Enter or comma adds a tag, Backspace on an empty input removes the last one. */
export function TagsField<TFieldValues extends FieldValues = FieldValues, TName extends FieldPath<TFieldValues> = FieldPath<TFieldValues>>({
  name,
  control,
  rules,
  shouldUnregister,
  disabled,
  hidden,
  label,
  description,
  unique = true,
  className,
  ...props
}: TagsFieldProps<TFieldValues, TName>) {
  const [draft, setDraft] = useState('')
  const t = useT()
  return (
    <FormField
      control={control}
      name={name}
      rules={rules}
      shouldUnregister={shouldUnregister}
      disabled={disabled}
      render={({ field }) => {
        const tags: string[] = Array.isArray(field.value) ? (field.value as string[]) : []
        const add = () => {
          const tag = draft.trim()
          setDraft('')
          if (!tag || (unique && tags.includes(tag))) return
          field.onChange([...tags, tag])
        }
        return (
          <FormItem className={cn(hidden && 'hidden')}>
            <FieldLabel label={label} required={props.required} />
            {tags.length > 0 && (
              <ul className="flex flex-wrap gap-1.5">
                {tags.map((tag, index) => (
                  <li key={`${tag}-${index}`}>
                    <Badge variant="secondary" className="gap-1">
                      {tag}
                      <button
                        type="button"
                        aria-label={t('forms.remove', { name: tag })}
                        disabled={field.disabled}
                        onClick={() => field.onChange(tags.filter((_, other) => other !== index))}
                      >
                        <X className="size-3" />
                      </button>
                    </Badge>
                  </li>
                ))}
              </ul>
            )}
            <FormControl>
              <Input
                className={cn('bg-card aria-invalid:border-destructive h-11 w-full', className)}
                {...props}
                name={field.name}
                ref={field.ref}
                disabled={field.disabled}
                value={draft}
                onChange={(event) => setDraft(event.target.value)}
                onBlur={() => {
                  add()
                  field.onBlur()
                }}
                onKeyDown={(event) => {
                  if (event.key === 'Enter' || event.key === ',') {
                    event.preventDefault()
                    add()
                  } else if (event.key === 'Backspace' && draft === '' && tags.length > 0) {
                    field.onChange(tags.slice(0, -1))
                  }
                }}
              />
            </FormControl>
            {description && <FormDescription>{description}</FormDescription>}
            <FormMessage />
          </FormItem>
        )
      }}
    />
  )
}
