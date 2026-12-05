import { z } from 'zod'

/*
 * Files go to Strapi's upload plugin (S3 provider in apps/strapi) through the
 * BFF: POST /api/strapi/upload, multipart `files`, as the signed-in user. The
 * form keeps what Strapi returns: the media id to link, and enough to preview.
 */

/** A file in Strapi's media library. `size` is Strapi's, in KB. */
export const uploadedMediaSchema = z.object({
  id: z.number(),
  documentId: z.string().optional(),
  url: z.string(),
  name: z.string(),
  mime: z.string(),
  size: z.number(),
})

export type UploadedMedia = z.infer<typeof uploadedMediaSchema>

export class UploadError extends Error {
  override name = 'UploadError'
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message)
  }
}

export const UPLOAD_URL = '/api/strapi/upload'

export async function uploadToStrapi(files: readonly File[], fetcher: typeof fetch = fetch): Promise<UploadedMedia[]> {
  if (files.length === 0) return []
  const body = new FormData()
  for (const file of files) body.append('files', file, file.name)

  const response = await fetcher(UPLOAD_URL, {
    method: 'POST',
    body,
    credentials: 'same-origin',
    headers: { accept: 'application/json' },
  })
  const json: unknown = await response.json().catch(() => null)
  if (!response.ok) {
    const message = (json as { error?: { message?: string } } | null)?.error?.message
    throw new UploadError(message ?? `Upload failed (${response.status})`, response.status)
  }
  return z.array(uploadedMediaSchema.loose()).parse(json).map(({ id, documentId, url, name, mime, size }) => ({ id, documentId, url, name, mime, size }))
}
