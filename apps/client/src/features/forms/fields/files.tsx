/**
 * Files: upload (progress, the field's limits checked before sending,
 * remove), image capture (the phone's camera), and a signature pad (mouse,
 * touch or stylus on a canvas, or a typed name for keyboard users), sent as
 * a PNG. Files go to the form's private storage first; the answers carry
 * their references only (packages/forms/SPEC.md §9, §11).
 */
import { formatBytes } from '@cms/forms'
import { Camera, Check, FileText, PenLine, Upload, X } from 'lucide-react'
import { useEffect, useId, useRef, useState } from 'react'
import { useController } from 'react-hook-form'

import { Button } from '@/components/ui/button'
import { useT } from '@/lib/i18n/use-t'
import { cn } from '@/lib/utils'

import { FormApiError, uploadFormFile, type UploadedFile } from '../api'
import { controlId, useFormRuntime } from '../context'
import { FieldShell } from '../field-shell'
import { NATIVE_INPUT, type FieldProps } from './types'

/** Whether a file's type is accepted (`image/*` patterns allowed; an empty list accepts anything). */
export function accepts(accept: readonly string[], type: string): boolean {
  if (accept.length === 0) return true
  const mime = type.toLowerCase()
  return accept.some((pattern) => {
    const p = pattern.toLowerCase()
    return p.endsWith('/*') ? mime.startsWith(p.slice(0, -1)) : mime === p
  })
}

/** A short name for a MIME type in the limits line (`PDF`, `JPEG`, `images`). */
function typeName(mime: string) {
  if (mime === 'image/*') return 'images'
  if (mime.includes('wordprocessingml')) return 'Word'
  if (mime === 'application/msword') return 'Word'
  return (mime.split('/')[1] ?? mime).toUpperCase()
}

interface Entry {
  key: string
  name: string
  size: number
  type: string
  ref?: string
  progress: number
  error?: string
  preview?: string
}

function useUploader(props: FieldProps) {
  const t = useT()
  const runtime = useFormRuntime()
  const { field } = useController({ name: props.path })
  const ext = props.schema['x-cms'] ?? {}
  const accept = Array.isArray(ext.accept) ? (ext.accept as string[]) : []
  const maxBytes = Math.min(typeof ext.maxFileSize === 'number' ? ext.maxFileSize : Infinity, runtime.limits.maxFileBytes)
  const single = props.type === 'signature'
  const maxItems = single ? 1 : (props.schema.maxItems ?? 10)
  const refs: string[] = single ? (typeof field.value === 'string' ? [field.value] : []) : Array.isArray(field.value) ? (field.value as string[]) : []
  const [pending, setPending] = useState<Entry[]>([])

  const done: Entry[] = refs.map((ref) => ({ key: ref, ref, progress: 1, name: runtime.files[ref]?.name ?? ref.slice(0, 8), size: runtime.files[ref]?.size ?? 0, type: runtime.files[ref]?.type ?? '' }))
  const entries = [...done, ...pending]
  const refsRef = useRef(refs)
  refsRef.current = refs

  const commit = (next: string[]) => field.onChange(single ? (next[0] ?? undefined) : next.length ? next : undefined)

  async function add(files: readonly File[] | readonly { blob: Blob; name: string }[]) {
    const room = maxItems - refs.length - pending.filter((entry) => !entry.error).length
    const list = [...files].map((file) => ('blob' in file ? { blob: file.blob, name: file.name } : { blob: file, name: file.name }))
    const rejected: Entry[] = []
    const accepted: Array<Entry & { blob: Blob }> = []
    list.forEach(({ blob, name }, index) => {
      const key = `${Date.now()}-${index}-${name}`
      const base = { key, name, size: blob.size, type: blob.type, progress: 0 }
      if (!single && index >= room) rejected.push({ ...base, error: t('formBuilder.tooManyFiles', { count: maxItems }) })
      else if (!accepts(accept, blob.type)) rejected.push({ ...base, error: t('formBuilder.fileWrongType', { name }) })
      else if (blob.size > maxBytes) rejected.push({ ...base, error: t('formBuilder.fileTooBig', { name, size: formatBytes(maxBytes) }) })
      else accepted.push({ ...base, blob, preview: blob.type.startsWith('image/') && typeof URL.createObjectURL === 'function' ? URL.createObjectURL(blob) : undefined })
    })
    setPending((current) => [...current.filter((entry) => !entry.error), ...rejected, ...accepted.map(({ blob: _blob, ...entry }) => entry)])
    if (accepted.length === 0) return
    runtime.setUploading(props.path, true)
    try {
      await Promise.all(
        accepted.map(async (entry) => {
          try {
            const send = async (fresh: boolean) =>
              uploadFormFile(
                runtime.slug,
                { field: props.fieldPath, file: entry.blob, name: entry.name, token: runtime.token, locale: runtime.form.locale, uploadToken: await runtime.uploadTicket(fresh) },
                { onProgress: (progress) => setPending((current) => current.map((item) => (item.key === entry.key ? { ...item, progress } : item))) },
              )
            // A ticket refused (expired, another network): one more try with a new one.
            const uploaded: UploadedFile = await send(false).catch((error: unknown) => {
              if (error instanceof FormApiError && error.code === 'START_REQUIRED') return send(true)
              throw error
            })
            runtime.rememberFile(uploaded)
            setPending((current) => current.filter((item) => item.key !== entry.key))
            const next = single ? [uploaded.ref] : [...refsRef.current, uploaded.ref]
            refsRef.current = next
            commit(next)
          } catch (error) {
            const code = error instanceof FormApiError ? error.code : undefined
            const message =
              code === 'FILE_TYPE'
                ? t('formBuilder.fileWrongType', { name: entry.name })
                : code === 'FILE_TOO_LARGE'
                  ? t('formBuilder.fileTooBig', { name: entry.name, size: formatBytes(maxBytes) })
                  : code === 'UPLOAD_QUOTA'
                    ? t('formBuilder.uploadQuota')
                    : `${t('forms.uploadFailed')}: ${entry.name}`
            setPending((current) => current.map((item) => (item.key === entry.key ? { ...item, error: message } : item)))
          }
        }),
      )
    } finally {
      runtime.setUploading(props.path, false)
    }
  }

  const remove = (entry: Entry) => {
    if (entry.ref) commit(refs.filter((ref) => ref !== entry.ref))
    else setPending((current) => current.filter((item) => item.key !== entry.key))
  }

  return { field, entries, add, remove, accept, maxBytes, maxItems, refs }
}

function FileList({ entries, remove, disabled }: { entries: Entry[]; remove: (entry: Entry) => void; disabled: boolean }) {
  const t = useT()
  if (entries.length === 0) return null
  return (
    <ul className="flex flex-col gap-2" aria-live="polite">
      {entries.map((entry) => (
        <li key={entry.key} className={cn('flex items-center gap-3 rounded-lg border bg-card px-3 py-2 text-sm', entry.error ? 'border-destructive/40' : 'border-border')} data-file={entry.name}>
          {entry.preview ? <img src={entry.preview} alt="" className="size-10 rounded object-cover" /> : <FileText aria-hidden className="size-5 shrink-0 text-muted-foreground" />}
          <div className="flex min-w-0 flex-1 flex-col gap-1">
            <span className="truncate font-medium">{entry.name}</span>
            {entry.error ? (
              <span className="text-destructive">{entry.error}</span>
            ) : entry.ref ? (
              <span className="flex items-center gap-1.5 text-muted-foreground">
                <Check aria-hidden className="size-3.5 text-primary" />
                {entry.size ? formatBytes(entry.size) : null}
                <span className="sr-only">{t('formBuilder.uploaded', { name: entry.name })}</span>
              </span>
            ) : (
              <>
                <progress className="h-1.5 w-full overflow-hidden rounded-full accent-primary" value={Math.round(entry.progress * 100)} max={100} aria-label={t('formBuilder.uploadingFile', { name: entry.name, percent: Math.round(entry.progress * 100) })} />
                <span className="sr-only">{t('formBuilder.uploadingFile', { name: entry.name, percent: Math.round(entry.progress * 100) })}</span>
              </>
            )}
          </div>
          {(entry.ref || entry.error) && (
            <Button type="button" variant="ghost" size="icon" className="size-9 shrink-0" disabled={disabled} aria-label={t('formBuilder.removeFile', { name: entry.name })} onClick={() => remove(entry)}>
              <X aria-hidden className="size-4" />
            </Button>
          )}
        </li>
      ))}
    </ul>
  )
}

export function FileField(props: FieldProps) {
  const { path, label, description, help, required, disabled } = props
  const t = useT()
  const { field, entries, add, remove, accept, maxBytes, maxItems, refs } = useUploader(props)
  const input = useRef<HTMLInputElement>(null)
  const [over, setOver] = useState(false)
  const capture = props.type === 'imageCapture'
  const types = accept.length ? accept.map(typeName).join(', ') : t('formBuilder.anyType')
  const limits = t('formBuilder.fileLimits', { types, size: formatBytes(maxBytes) })
  const full = refs.length >= maxItems
  return (
    <FieldShell path={path} label={label} description={description} help={help ? `${help} ${limits}` : limits} required={required} disabled={disabled}>
      {(control) => (
        <div className="flex flex-col gap-3">
          <div
            onDragOver={(event) => {
              if (disabled || full) return
              event.preventDefault()
              setOver(true)
            }}
            onDragLeave={() => setOver(false)}
            onDrop={(event) => {
              event.preventDefault()
              setOver(false)
              if (!disabled && !full) void add([...event.dataTransfer.files])
            }}
            className={cn('flex flex-col items-start gap-2 rounded-xl border-2 border-dashed border-input p-4 sm:flex-row sm:items-center', over && 'border-primary bg-primary/5')}
          >
            <input
              id={control.id}
              ref={(element) => {
                input.current = element
                field.ref(element)
              }}
              type="file"
              className="peer sr-only"
              accept={capture ? 'image/*' : accept.join(',') || undefined}
              capture={capture ? 'environment' : undefined}
              multiple={!capture && maxItems > 1}
              disabled={disabled || full}
              aria-describedby={control.describedBy}
              aria-invalid={control.invalid || undefined}
              aria-required={required || undefined}
              onChange={(event) => {
                const files = [...(event.target.files ?? [])]
                event.target.value = ''
                void add(files)
              }}
            />
            {/* What the mouse clicks; the keyboard and screen readers use the file input (its focus ring shows here). */}
            <span
              aria-hidden
              onClick={() => (disabled || full ? undefined : input.current?.click())}
              className={cn(
                'inline-flex h-10 cursor-pointer items-center gap-2 rounded-md border border-input bg-background px-4 text-sm font-medium shadow-xs hover:bg-accent peer-focus-visible:ring-2 peer-focus-visible:ring-ring peer-focus-visible:ring-offset-2',
                (disabled || full) && 'cursor-not-allowed opacity-50',
              )}
            >
              {capture ? <Camera className="size-4" /> : <Upload className="size-4" />}
              {capture ? (refs.length ? t('formBuilder.retakePhoto') : t('formBuilder.takePhoto')) : maxItems > 1 ? t('formBuilder.chooseFiles') : t('formBuilder.chooseFile')}
            </span>
            {!capture && <span className="text-sm text-muted-foreground">{t('formBuilder.dropFiles')}</span>}
          </div>
          <FileList entries={entries} remove={remove} disabled={disabled} />
        </div>
      )}
    </FieldShell>
  )
}

// ─── Signature ───────────────────────────────────────────────────────────────

const PAD_HEIGHT = 180

export function SignatureField(props: FieldProps) {
  const { path, label, description, help, required, disabled } = props
  const t = useT()
  const { idPrefix } = useFormRuntime()
  const { field, add, entries } = useUploader(props)
  const canvas = useRef<HTMLCanvasElement>(null)
  const drawing = useRef(false)
  const [drawn, setDrawn] = useState(false)
  const [typed, setTyped] = useState('')
  const [saving, setSaving] = useState(false)
  const typedId = useId()
  const ref = typeof field.value === 'string' ? field.value : undefined
  const failed = entries.find((entry) => entry.error)

  // The canvas at the device's pixel ratio, its ink in the text colour.
  useEffect(() => {
    const element = canvas.current
    if (!element || ref) return
    const ratio = window.devicePixelRatio || 1
    element.width = element.clientWidth * ratio
    element.height = PAD_HEIGHT * ratio
    const context = element.getContext('2d')
    if (!context) return
    context.scale(ratio, ratio)
    context.lineWidth = 2.5
    context.lineCap = 'round'
    context.lineJoin = 'round'
    context.strokeStyle = '#111827'
  }, [ref])

  const point = (event: React.PointerEvent<HTMLCanvasElement>) => {
    const rect = event.currentTarget.getBoundingClientRect()
    return { x: event.clientX - rect.left, y: event.clientY - rect.top }
  }

  const clear = () => {
    const element = canvas.current
    const context = element?.getContext('2d')
    if (element && context) {
      context.save()
      context.setTransform(1, 0, 0, 1, 0, 0)
      context.clearRect(0, 0, element.width, element.height)
      context.restore()
    }
    setDrawn(false)
  }

  /** The typed name, written on the pad in a handwriting-like face. */
  const writeTyped = () => {
    const element = canvas.current
    const context = element?.getContext('2d')
    if (!element || !context) return
    clear()
    context.save()
    context.fillStyle = '#111827'
    context.font = `italic 40px "Segoe Script", "Bradley Hand", "Brush Script MT", cursive`
    context.textBaseline = 'middle'
    context.fillText(typed.trim(), 16, PAD_HEIGHT / 2, element.clientWidth - 32)
    context.restore()
  }

  async function save() {
    const element = canvas.current
    if (!element) return
    if (typed.trim()) writeTyped()
    setSaving(true)
    try {
      // White behind the ink: a PNG that reads on any background.
      const copy = document.createElement('canvas')
      copy.width = element.width
      copy.height = element.height
      const context = copy.getContext('2d')
      if (!context) return
      context.fillStyle = '#ffffff'
      context.fillRect(0, 0, copy.width, copy.height)
      context.drawImage(element, 0, 0)
      const blob = await new Promise<Blob | null>((resolve) => copy.toBlob(resolve, 'image/png'))
      if (blob) await add([{ blob, name: 'signature.png' }])
    } finally {
      setSaving(false)
    }
  }

  return (
    <FieldShell path={path} label={label} description={description} help={help ?? t('formBuilder.signatureHelp')} required={required} disabled={disabled} group>
      {(control) =>
        ref ? (
          <div className="flex flex-wrap items-center gap-3">
            <p className="text-sm font-medium" role="status">
              <PenLine aria-hidden className="me-2 inline size-4 text-primary" />
              {t('formBuilder.signatureSaved')}
            </p>
            <Button
              id={control.id}
              ref={field.ref}
              type="button"
              variant="outline"
              disabled={disabled}
              onClick={() => {
                field.onChange(undefined)
                setTyped('')
                setDrawn(false)
              }}
            >
              {t('formBuilder.signatureChange')}
            </Button>
          </div>
        ) : (
          <div className="flex flex-col gap-3">
            <canvas
              ref={canvas}
              role="img"
              aria-label={t('formBuilder.signaturePad')}
              aria-describedby={control.describedBy}
              data-signature-pad
              style={{ height: PAD_HEIGHT, touchAction: 'none' }}
              className={cn('w-full rounded-xl border-2 border-dashed border-input bg-white', control.invalid && 'border-destructive', disabled && 'pointer-events-none opacity-50')}
              onPointerDown={(event) => {
                const context = event.currentTarget.getContext('2d')
                if (!context) return
                event.currentTarget.setPointerCapture(event.pointerId)
                drawing.current = true
                const { x, y } = point(event)
                context.beginPath()
                context.moveTo(x, y)
                context.lineTo(x + 0.1, y + 0.1)
                context.stroke()
                setDrawn(true)
                if (typed) setTyped('')
              }}
              onPointerMove={(event) => {
                if (!drawing.current) return
                const context = event.currentTarget.getContext('2d')
                if (!context) return
                const { x, y } = point(event)
                context.lineTo(x, y)
                context.stroke()
              }}
              onPointerUp={() => {
                drawing.current = false
              }}
              onPointerCancel={() => {
                drawing.current = false
              }}
            />
            <div className="flex flex-col gap-1.5">
              <label htmlFor={typedId} className="text-sm">
                {t('formBuilder.signatureTyped')}
              </label>
              <input
                id={typedId}
                className={cn(NATIVE_INPUT, 'max-w-md')}
                value={typed}
                maxLength={80}
                autoComplete="name"
                disabled={disabled}
                onChange={(event) => setTyped(event.target.value)}
              />
            </div>
            <div className="flex flex-wrap gap-2">
              <Button id={control.id} ref={field.ref} type="button" disabled={disabled || saving || (!drawn && !typed.trim())} onClick={() => void save()}>
                {saving ? t('forms.uploading') : t('formBuilder.signatureSave')}
              </Button>
              <Button
                type="button"
                variant="ghost"
                disabled={disabled || (!drawn && !typed)}
                onClick={() => {
                  clear()
                  setTyped('')
                }}
              >
                {t('formBuilder.signatureClear')}
              </Button>
            </div>
            {failed?.error && (
              <p className="text-sm text-destructive" role="alert" id={controlId(idPrefix, `${path}-upload`)}>
                {failed.error}
              </p>
            )}
          </div>
        )
      }
    </FieldShell>
  )
}
