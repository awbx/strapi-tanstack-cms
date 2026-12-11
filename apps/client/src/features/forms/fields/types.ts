import type { ControlElement, DataFieldType, JsonSchema } from '@cms/forms'

/** What the element renderer hands every field widget. */
export interface FieldProps {
  /** Data path with indexes: `email`, `attendees.0.name` (the react-hook-form name). */
  path: string
  /** Field path without indexes (`attendees.name`): uploads and options name the field with it. */
  fieldPath: string
  type: DataFieldType
  schema: JsonSchema
  control: ControlElement
  /** Texts resolved and piped. */
  label: string
  description?: string
  help?: string
  placeholder?: string
  required: boolean
  disabled: boolean
}

/** A resolved text of the `x-cms` extension (strings once resolved). */
export const textOf = (value: unknown): string | undefined => (typeof value === 'string' && value ? value : undefined)

/** Input classes shared by the widgets that are not shadcn inputs. */
export const NATIVE_INPUT =
  'flex h-11 w-full rounded-lg border border-input bg-card px-3.5 py-2 text-base shadow-xs ring-offset-background transition-[border-color,box-shadow] placeholder:text-muted-foreground/80 hover:border-foreground/25 focus-visible:border-ring focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/30 disabled:cursor-not-allowed disabled:opacity-50 aria-invalid:border-destructive md:text-sm'
