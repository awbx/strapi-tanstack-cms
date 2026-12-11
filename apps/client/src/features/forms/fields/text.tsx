/**
 * Text fields: short and long text, rich text (paragraphs), email, phone
 * (E.164 with a country picker), URL, password or PIN, colour.
 */
import { lazy, Suspense, useEffect, useState } from 'react'
import { useController } from 'react-hook-form'

import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'
import { useT } from '@/lib/i18n/use-t'
import { cn } from '@/lib/utils'

import { FieldShell } from '../field-shell'
import { NATIVE_INPUT, textOf, type FieldProps } from './types'

const PhoneInput = lazy(() => import('@/components/ui/phone-input'))

const AUTOCOMPLETE: Partial<Record<string, string>> = { email: 'email', phone: 'tel', url: 'url' }
const INPUT_TYPE: Partial<Record<string, string>> = { email: 'email', url: 'url', password: 'password' }

export function TextInputField(props: FieldProps) {
  const { path, type, schema, label, description, help, placeholder, required, disabled } = props
  const { field } = useController({ name: path })
  const multi = type === 'longText'
  const pin = type === 'password' && schema['x-cms']?.pin === true
  return (
    <FieldShell path={path} label={label} description={description} help={help} required={required} disabled={disabled}>
      {(control) =>
        multi ? (
          <Textarea
            id={control.id}
            aria-describedby={control.describedBy}
            aria-invalid={control.invalid || undefined}
            aria-required={required || undefined}
            disabled={disabled}
            name={field.name}
            ref={field.ref}
            value={typeof field.value === 'string' ? field.value : ''}
            onChange={(event) => field.onChange(event.target.value)}
            onBlur={field.onBlur}
            maxLength={schema.maxLength}
            placeholder={placeholder}
            rows={5}
            className="bg-card aria-invalid:border-destructive"
          />
        ) : (
          <Input
            id={control.id}
            aria-describedby={control.describedBy}
            aria-invalid={control.invalid || undefined}
            aria-required={required || undefined}
            disabled={disabled}
            name={field.name}
            ref={field.ref}
            type={INPUT_TYPE[type] ?? 'text'}
            inputMode={pin ? 'numeric' : type === 'email' ? 'email' : type === 'url' ? 'url' : undefined}
            autoComplete={type === 'password' ? 'new-password' : (AUTOCOMPLETE[type] ?? 'off')}
            value={typeof field.value === 'string' ? field.value : ''}
            onChange={(event) => field.onChange(event.target.value)}
            onBlur={field.onBlur}
            maxLength={schema.maxLength}
            minLength={schema.minLength}
            placeholder={placeholder}
            className="h-11"
          />
        )
      }
    </FieldShell>
  )
}

export function PhoneField(props: FieldProps) {
  const { path, schema, label, description, help, placeholder, required, disabled } = props
  const { field } = useController({ name: path })
  // The country picker's code loads in the browser; a plain tel input until then.
  const [ready, setReady] = useState(false)
  useEffect(() => setReady(true), [])
  const defaultCountry = textOf(schema['x-cms']?.defaultCountry)?.toUpperCase()
  return (
    <FieldShell path={path} label={label} description={description} help={help} required={required} disabled={disabled}>
      {(control) => {
        const common = {
          id: control.id,
          'aria-describedby': control.describedBy,
          'aria-invalid': control.invalid || undefined,
          'aria-required': required || undefined,
          disabled,
          name: field.name,
          autoComplete: 'tel',
          placeholder,
        }
        const fallback = <Input {...common} type="tel" className="h-11" value={typeof field.value === 'string' ? field.value : ''} onChange={(event) => field.onChange(event.target.value)} onBlur={field.onBlur} />
        if (!ready) return fallback
        return (
          <Suspense fallback={fallback}>
            <PhoneInput
              {...common}
              ref={field.ref}
              value={typeof field.value === 'string' ? field.value : ''}
              onChange={(value) => field.onChange(value || undefined)}
              onBlur={field.onBlur}
              defaultCountry={(defaultCountry ?? 'FR') as never}
            />
          </Suspense>
        )
      }}
    </FieldShell>
  )
}

/** A rich-text answer as the schema wants it: a ProseMirror doc of paragraphs (blank line) and line breaks. */
export function textToDoc(text: string) {
  const paragraphs = text
    .replace(/\r\n/g, '\n')
    .split(/\n{2,}/)
    .map((block) => block.trim())
    .filter(Boolean)
  if (paragraphs.length === 0) return undefined
  return {
    type: 'doc',
    content: paragraphs.map((block) => ({
      type: 'paragraph',
      content: block.split('\n').flatMap((line, index) => [...(index > 0 ? [{ type: 'hardBreak' }] : []), ...(line ? [{ type: 'text', text: line }] : [])]),
    })),
  }
}

/** The plain text of such a doc (to edit it again). */
export function docToText(doc: unknown): string {
  const content = (doc as { content?: Array<{ content?: Array<{ type: string; text?: string }> }> } | null)?.content
  if (!Array.isArray(content)) return ''
  return content.map((paragraph) => (paragraph.content ?? []).map((node) => (node.type === 'hardBreak' ? '\n' : (node.text ?? ''))).join('')).join('\n\n')
}

export function RichTextField(props: FieldProps) {
  const { path, label, description, help, placeholder, required, disabled } = props
  const t = useT()
  const { field } = useController({ name: path })
  const [text, setText] = useState(() => docToText(field.value))
  // A value set from outside (a restored draft, "start over").
  useEffect(() => {
    if (JSON.stringify(textToDoc(text)) !== JSON.stringify(field.value ?? undefined)) setText(docToText(field.value))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [field.value])
  return (
    <FieldShell path={path} label={label} description={description} help={help ?? t('formBuilder.paragraphsHelp')} required={required} disabled={disabled}>
      {(control) => (
        <Textarea
          id={control.id}
          aria-describedby={control.describedBy}
          aria-invalid={control.invalid || undefined}
          aria-required={required || undefined}
          disabled={disabled}
          name={field.name}
          ref={field.ref}
          rows={6}
          placeholder={placeholder}
          value={text}
          onChange={(event) => {
            setText(event.target.value)
            field.onChange(textToDoc(event.target.value))
          }}
          onBlur={field.onBlur}
          className="bg-card aria-invalid:border-destructive"
        />
      )}
    </FieldShell>
  )
}

const COLOR = /^#[0-9a-fA-F]{6}$/

export function ColorField(props: FieldProps) {
  const { path, label, description, help, required, disabled } = props
  const t = useT()
  const { field } = useController({ name: path })
  const value = typeof field.value === 'string' ? field.value : ''
  return (
    <FieldShell path={path} label={label} description={description} help={help} required={required} disabled={disabled}>
      {(control) => (
        <div className="flex items-center gap-3">
          <input
            id={control.id}
            type="color"
            aria-describedby={control.describedBy}
            aria-invalid={control.invalid || undefined}
            aria-required={required || undefined}
            disabled={disabled}
            value={COLOR.test(value) ? value : '#000000'}
            onChange={(event) => field.onChange(event.target.value)}
            onBlur={field.onBlur}
            className="h-11 w-16 cursor-pointer rounded-lg border border-input bg-card p-1 disabled:cursor-not-allowed"
          />
          <input
            aria-label={t('formBuilder.colorCode')}
            aria-describedby={control.describedBy}
            disabled={disabled}
            className={cn(NATIVE_INPUT, 'w-32 font-mono')}
            value={value}
            placeholder="#000000"
            maxLength={7}
            onChange={(event) => field.onChange(event.target.value)}
            onBlur={field.onBlur}
            name={field.name}
            ref={field.ref}
          />
        </div>
      )}
    </FieldShell>
  )
}
