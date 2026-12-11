/**
 * The frame of every field: its label (or a fieldset's legend for groups of
 * controls), the description above, the help and the error under it, wired
 * to the control with ids (`aria-describedby`, `aria-invalid`).
 */
import type { ReactNode } from 'react'

import { cn } from '@/lib/utils'
import { useT } from '@/lib/i18n/use-t'

import { controlId, useFormRuntime } from './context'

export interface ControlProps {
  /** The control's id (the label points at it). */
  id: string
  /** Description, help and error ids, for `aria-describedby`. */
  describedBy: string | undefined
  invalid: boolean
  required: boolean
  disabled: boolean
}

interface FieldShellProps {
  path: string
  label: string
  description?: string
  help?: string
  required: boolean
  disabled?: boolean
  /** Several controls (radios, checkboxes, parts): a fieldset and its legend. */
  group?: boolean
  /** The label reads for the screen readers only (a single checkbox carries its own). */
  hideLabel?: boolean
  className?: string
  children: (control: ControlProps) => ReactNode
}

export function RequiredMark() {
  const t = useT()
  return (
    <>
      <span className="text-destructive" aria-hidden>
        {' '}
        *
      </span>
      <span className="sr-only"> ({t('formBuilder.required')})</span>
    </>
  )
}

export function FieldShell({ path, label, description, help, required, disabled = false, group, hideLabel, className, children }: FieldShellProps) {
  const { idPrefix, errors } = useFormRuntime()
  const id = controlId(idPrefix, path)
  const error = errors[path]
  const descriptionId = description ? `${id}-description` : undefined
  const helpId = help ? `${id}-help` : undefined
  const errorId = error ? `${id}-error` : undefined
  const describedBy = [descriptionId, helpId, errorId].filter(Boolean).join(' ') || undefined
  const control = children({ id, describedBy, invalid: !!error, required, disabled })
  const labelClass = cn('text-sm font-medium leading-6', error && 'text-destructive', hideLabel && 'sr-only')

  const body = (
    <>
      {description && (
        <p id={descriptionId} className="text-sm text-muted-foreground">
          {description}
        </p>
      )}
      {control}
      {help && (
        <p id={helpId} className="text-sm text-muted-foreground">
          {help}
        </p>
      )}
      {error && (
        <p id={errorId} className="text-sm font-medium text-destructive" data-field-error={path}>
          {error}
        </p>
      )}
    </>
  )

  if (group) {
    return (
      <fieldset className={cn('flex min-w-0 flex-col gap-2', className)} aria-describedby={describedBy} data-field={path} aria-invalid={error ? true : undefined}>
        <legend className={cn(labelClass, 'mb-1')}>
          {label}
          {required && <RequiredMark />}
        </legend>
        {body}
      </fieldset>
    )
  }
  return (
    <div className={cn('flex min-w-0 flex-col gap-2', className)} data-field={path}>
      <label htmlFor={id} className={labelClass}>
        {label}
        {required && <RequiredMark />}
      </label>
      {body}
    </div>
  )
}

/** The error of a part of a composite (`name.first`), under that part. */
export function PartError({ path }: { path: string }) {
  const { idPrefix, errors } = useFormRuntime()
  const error = errors[path]
  if (!error) return null
  return (
    <p id={`${controlId(idPrefix, path)}-error`} className="text-sm font-medium text-destructive" data-field-error={path}>
      {error}
    </p>
  )
}

/** `aria-describedby` of a part: its error. */
export function partDescribedBy(prefix: string, errors: Record<string, string>, path: string) {
  return errors[path] ? `${controlId(prefix, path)}-error` : undefined
}
