/**
 * What every field of a rendered form reads: the resolved form, the live
 * conditions and calculations, the errors to show, piping, uploads.
 */
import { pipe as pipeText, type ResolvedForm } from '@cms/forms'
import { createContext, useContext } from 'react'

import type { UploadedFile } from './api'
import type { LiveForm } from './model'

export interface FormRuntime {
  slug: string
  form: ResolvedForm
  token?: string
  /** Unique per rendered form: element ids. */
  idPrefix: string
  live: LiveForm
  /** Errors by where they show (model.ts `errorTarget`). */
  errors: Record<string, string>
  /** Files uploaded in this visit (or restored with the draft), by ref. */
  files: Record<string, Omit<UploadedFile, 'ref'>>
  rememberFile: (file: UploadedFile) => void
  /** Uploads in progress (submitting waits for them). */
  setUploading: (path: string, busy: boolean) => void
  /** The upload ticket of POST .../start (asked once, again when it expires or `fresh`). */
  uploadTicket: (fresh?: boolean) => Promise<string | undefined>
  /** Limits of the server. */
  limits: { maxFileBytes: number; maxSubmissionBytes: number }
  /** Levels added to the definition's headings (h2 → h3 under a step's title or a section's): the page's outline. */
  headingShift: number
  /** Turnstile goes where the definition puts a captcha element (else before the buttons). */
  captcha?: React.ReactNode
}

export const FormRuntimeContext = createContext<FormRuntime | null>(null)

export function useFormRuntime(): FormRuntime {
  const runtime = useContext(FormRuntimeContext)
  if (!runtime) throw new Error('useFormRuntime outside a FormRenderer')
  return runtime
}

/** A text with `{{answers}}` piped in, as plain text (React escapes it). */
export function usePipe() {
  const { form, live } = useFormRuntime()
  return (text: unknown) => (typeof text === 'string' && text ? pipeText(text, form, live.data) : '')
}

/** The id of a field's (or a part's) control: `<prefix>-attendees-0-name`. */
export const controlId = (prefix: string, path: string) => `${prefix}-${path.replace(/[^A-Za-z0-9_-]/g, '-')}`
