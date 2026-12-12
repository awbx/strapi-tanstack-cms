import { FileIcon, LoaderCircle, X } from 'lucide-react'
import { useState } from 'react'
import type { ControllerRenderProps, FieldPath, FieldValues } from 'react-hook-form'

import { FormControl, FormDescription, FormField, FormItem, FormMessage, useFormField } from '@/components/ui/form'
import { Input } from '@/components/ui/input'
import { strapiPublicUrl } from '@/lib/strapi-url'
import { cn } from '@/lib/utils'

import { type UploadedMedia, uploadToStrapi } from '../upload'
import { type BaseFieldProps, FieldLabel } from './field-label'
import { useT } from '@/lib/i18n/use-t'

/*
 * File fields upload as soon as files are picked, through the BFF to Strapi's
 * upload plugin (S3), and hold the returned media: one UploadedMedia (or
 * null), or an array of them. Link them on submit by `id`. Removing a file
 * only drops it from the form; it stays in the media library.
 */

interface FileFieldOptions {
  /** `accept` of the file input, e.g. ['image/png', 'image/jpeg']. */
  acceptedTypes?: string[]
  /** Per file, in bytes. Default 10 MB. */
  maxFileSize?: number
  required?: boolean
  disabled?: boolean
  hidden?: boolean
  className?: string
  /** Swappable for tests. */
  upload?: (files: readonly File[]) => Promise<UploadedMedia[]>
}

type OneFileFieldProps<TFieldValues extends FieldValues, TName extends FieldPath<TFieldValues>> = BaseFieldProps<TFieldValues, TName> &
  FileFieldOptions

type MultipleFileFieldProps<TFieldValues extends FieldValues, TName extends FieldPath<TFieldValues>> = BaseFieldProps<TFieldValues, TName> &
  FileFieldOptions & {
    maxFiles?: number
  }

const MB = 1024 * 1024

/* S3 media URLs are absolute; the local provider's are relative to Strapi's public URL. */
function mediaUrl(url: string) {
  return /^https?:\/\//.test(url) ? url : `${strapiPublicUrl()}${url}`
}

export function OneFileField<TFieldValues extends FieldValues = FieldValues, TName extends FieldPath<TFieldValues> = FieldPath<TFieldValues>>({
  name,
  control,
  rules,
  shouldUnregister,
  disabled,
  label,
  description,
  ...options
}: OneFileFieldProps<TFieldValues, TName>) {
  return (
    <FormField
      control={control}
      name={name}
      rules={rules}
      shouldUnregister={shouldUnregister}
      disabled={disabled}
      render={({ field }) => (
        <FileFieldBody
          field={field}
          label={label}
          description={description}
          options={options}
          multiple={false}
          media={field.value ? [field.value as UploadedMedia] : []}
          onMediaChange={(media) => field.onChange(media[0] ?? null)}
        />
      )}
    />
  )
}

export function MultipleFileField<
  TFieldValues extends FieldValues = FieldValues,
  TName extends FieldPath<TFieldValues> = FieldPath<TFieldValues>,
>({ name, control, rules, shouldUnregister, disabled, label, description, maxFiles = 5, ...options }: MultipleFileFieldProps<TFieldValues, TName>) {
  return (
    <FormField
      control={control}
      name={name}
      rules={rules}
      shouldUnregister={shouldUnregister}
      disabled={disabled}
      render={({ field }) => (
        <FileFieldBody
          field={field}
          label={label}
          description={description}
          options={options}
          multiple
          maxFiles={maxFiles}
          media={Array.isArray(field.value) ? (field.value as UploadedMedia[]) : []}
          onMediaChange={(media) => field.onChange(media)}
        />
      )}
    />
  )
}

interface FileFieldBodyProps {
  field: Pick<ControllerRenderProps, 'name' | 'ref' | 'disabled' | 'onBlur'>
  label?: string
  description?: string
  options: FileFieldOptions
  multiple: boolean
  maxFiles?: number
  media: UploadedMedia[]
  onMediaChange: (media: UploadedMedia[]) => void
}

function FileFieldBody({ field, label, description, options, multiple, maxFiles = 1, media, onMediaChange }: FileFieldBodyProps) {
  const { acceptedTypes, maxFileSize = 10 * MB, required, hidden, className, upload = uploadToStrapi } = options
  const [uploading, setUploading] = useState(false)
  const [problem, setProblem] = useState<string | null>(null)
  const t = useT()

  async function onPick(list: FileList | null, input: HTMLInputElement) {
    const files = Array.from(list ?? [])
    input.value = ''
    if (files.length === 0) return
    setProblem(null)

    const tooBig = files.find((file) => file.size > maxFileSize)
    if (tooBig) return setProblem(t('forms.tooBig', { name: tooBig.name, size: Math.round(maxFileSize / MB) }))
    const wrongType = acceptedTypes?.length ? files.find((file) => !acceptedTypes.includes(file.type)) : undefined
    if (wrongType) return setProblem(t('forms.wrongType', { name: wrongType.name }))
    if (multiple && media.length + files.length > maxFiles) return setProblem(t('forms.maxFiles', { count: maxFiles }))

    setUploading(true)
    try {
      const uploaded = await upload(multiple ? files : files.slice(0, 1))
      onMediaChange(multiple ? [...media, ...uploaded] : uploaded)
    } catch (error) {
      setProblem(error instanceof Error ? t.message(error.message) : t('forms.uploadFailed'))
    } finally {
      setUploading(false)
      field.onBlur()
    }
  }

  return (
    <FormItem className={cn(hidden && 'hidden')}>
      <FieldLabel label={label} required={required} />
      <FormControl>
        <Input
          className={cn('w-full', className)}
          type="file"
          name={field.name}
          ref={field.ref}
          multiple={multiple}
          accept={acceptedTypes?.join(',')}
          disabled={field.disabled || uploading || (multiple ? media.length >= maxFiles : false)}
          aria-busy={uploading}
          onChange={(event) => void onPick(event.target.files, event.currentTarget)}
        />
      </FormControl>
      {uploading && (
        <p className="text-muted-foreground flex items-center gap-2 text-sm">
          <LoaderCircle className="size-4 animate-spin" /> {t('forms.uploading')}
        </p>
      )}
      {media.length > 0 && (
        <ul className="flex flex-wrap gap-2">
          {media.map((item) => (
            <li key={item.id} className="relative flex items-center gap-2 rounded-md border p-2 text-sm">
              {item.mime.startsWith('image/') ? (
                <img src={mediaUrl(item.url)} alt="" className="size-10 rounded object-cover" />
              ) : (
                <FileIcon className="size-5" />
              )}
              <span className="max-w-40 truncate">{item.name}</span>
              <button
                type="button"
                aria-label={t('forms.remove', { name: item.name })}
                disabled={field.disabled || uploading}
                onClick={() => onMediaChange(media.filter((other) => other.id !== item.id))}
              >
                <X className="size-4" />
              </button>
            </li>
          ))}
        </ul>
      )}
      {description && <FormDescription>{description}</FormDescription>}
      {problem ? <UploadProblem message={problem} /> : <FormMessage />}
    </FormItem>
  )
}

function UploadProblem({ message }: { message: string }) {
  const { formMessageId } = useFormField()
  return (
    <p id={formMessageId} role="alert" className="text-destructive text-sm font-medium">
      {message}
    </p>
  )
}
