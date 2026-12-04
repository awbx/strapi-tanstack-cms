// @vitest-environment jsdom
import { standardSchemaResolver } from '@hookform/resolvers/standard-schema'
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, expectTypeOf, it, vi } from 'vitest'
import { z } from 'zod'

import { CheckboxField } from './fields/checkbox'
import { MultipleFileField, OneFileField } from './fields/file'
import { NumberField } from './fields/number'
import { SubmitButton } from './fields/submit'
import { TagsField } from './fields/tags'
import { TextField } from './fields/text'
import { setStrapiErrors } from './strapi-errors'
import { SuperForm } from './super-form'
import { uploadedMediaSchema, uploadToStrapi } from './upload'
import { useTypedForm } from './use-typed-form'

const schema = z.object({
  email: z.email('Enter an email'),
  age: z.number({ error: 'Enter your age' }).int().min(18, 'Adults only'),
  topics: z.array(z.string()).min(1, 'Pick a topic'),
  terms: z.boolean().refine(Boolean, 'Accept the terms'),
  // Trimmed on submit: what onSubmit receives differs from what the fields hold.
  name: z.string().transform((value) => value.trim()),
})

type Input = z.input<typeof schema>
type Output = z.output<typeof schema>

function SignUpForm({ onSubmit, onReady }: { onSubmit: (values: Output) => void; onReady?: (form: ReturnType<typeof useTypedForm<Input, Output>>) => void }) {
  const form = useTypedForm<Input, Output>({
    defaultValues: { email: '', age: undefined as unknown as number, topics: [], terms: false, name: '' },
    resolver: standardSchemaResolver(schema),
  })
  onReady?.(form)
  return (
    <SuperForm form={form} onSubmit={onSubmit}>
      <TextField control={form.control} name="email" label="Email" required />
      <TextField control={form.control} name="name" label="Name" />
      <NumberField control={form.control} name="age" label="Age" required />
      <TagsField control={form.control} name="topics" label="Topics" />
      <CheckboxField control={form.control} name="terms" label="I accept the terms" />
      <SubmitButton label="Sign up" />
    </SuperForm>
  )
}

afterEach(cleanup)

describe('typed forms', () => {
  it('types fields by name and onSubmit by the schema output', () => {
    expectTypeOf<Parameters<typeof SuperForm<Input, object, Output>>[0]['onSubmit']>().parameter(0).toEqualTypeOf<Output>()
    // @ts-expect-error a name the schema does not have
    ;<TextField control={undefined as never as ReturnType<typeof useTypedForm<Input, Output>>['control']} name="nope" />
  })

  it('shows the schema errors and does not submit', async () => {
    const onSubmit = vi.fn()
    render(<SignUpForm onSubmit={onSubmit} />)
    fireEvent.click(screen.getByRole('button', { name: 'Sign up' }))

    expect(await screen.findByText('Enter an email')).toBeTruthy()
    expect(screen.getByText('Enter your age')).toBeTruthy()
    expect(screen.getByText('Pick a topic')).toBeTruthy()
    expect(screen.getByText('Accept the terms')).toBeTruthy()
    expect(onSubmit).not.toHaveBeenCalled()
  })

  it('submits the parsed values', async () => {
    const onSubmit = vi.fn()
    render(<SignUpForm onSubmit={onSubmit} />)
    fireEvent.change(screen.getByLabelText(/Email/), { target: { value: 'ada@example.com' } })
    fireEvent.change(screen.getByLabelText('Name'), { target: { value: '  Ada  ' } })
    fireEvent.change(screen.getByLabelText(/Age/), { target: { value: '36' } })
    const topics = screen.getByLabelText('Topics')
    fireEvent.change(topics, { target: { value: 'math' } })
    fireEvent.keyDown(topics, { key: 'Enter' })
    fireEvent.click(screen.getByRole('checkbox'))
    fireEvent.click(screen.getByRole('button', { name: 'Sign up' }))

    await waitFor(() => expect(onSubmit).toHaveBeenCalledTimes(1))
    expect(onSubmit.mock.calls[0]![0]).toEqual({ email: 'ada@example.com', name: 'Ada', age: 36, topics: ['math'], terms: true })
  })

  it('uploads picked files and keeps the Strapi media', async () => {
    const upload = vi.fn(async (files: readonly File[]) =>
      files.map((file, index) => ({ id: 40 + index, url: `https://bucket.example/${file.name}`, name: file.name, mime: file.type, size: 1 })),
    )
    const onSubmit = vi.fn()
    const mediaSchema = z.object({ cover: uploadedMediaSchema.nullable().refine(Boolean, 'Add a cover'), gallery: z.array(uploadedMediaSchema) })
    function MediaForm() {
      const form = useTypedForm<z.input<typeof mediaSchema>, z.output<typeof mediaSchema>>({
        defaultValues: { cover: null, gallery: [] },
        resolver: standardSchemaResolver(mediaSchema),
      })
      return (
        <SuperForm form={form} onSubmit={onSubmit}>
          <OneFileField control={form.control} name="cover" label="Cover" upload={upload} acceptedTypes={['image/png']} />
          <MultipleFileField control={form.control} name="gallery" label="Gallery" upload={upload} maxFiles={3} />
          <SubmitButton label="Save" />
        </SuperForm>
      )
    }
    render(<MediaForm />)

    fireEvent.click(screen.getByRole('button', { name: 'Save' }))
    expect(await screen.findByText('Add a cover')).toBeTruthy()

    // Refused before uploading.
    fireEvent.change(screen.getByLabelText('Cover'), { target: { files: [new File(['x'], 'notes.txt', { type: 'text/plain' })] } })
    expect(await screen.findByText('notes.txt is not an accepted file type')).toBeTruthy()
    expect(upload).not.toHaveBeenCalled()

    fireEvent.change(screen.getByLabelText('Cover'), { target: { files: [new File(['x'], 'cover.png', { type: 'image/png' })] } })
    fireEvent.change(screen.getByLabelText('Gallery'), {
      target: { files: [new File(['a'], 'a.pdf', { type: 'application/pdf' }), new File(['b'], 'b.pdf', { type: 'application/pdf' })] },
    })
    expect(await screen.findByText('cover.png')).toBeTruthy()
    expect(await screen.findByText('b.pdf')).toBeTruthy()

    fireEvent.click(screen.getByRole('button', { name: 'Save' }))
    await waitFor(() => expect(onSubmit).toHaveBeenCalledTimes(1))
    const values = onSubmit.mock.calls[0]![0] as z.output<typeof mediaSchema>
    expect(values.cover).toMatchObject({ id: 40, name: 'cover.png', mime: 'image/png' })
    expect(values.gallery.map((media) => media.id)).toEqual([40, 41])
  })

  it('uploads through the BFF as multipart `files`', async () => {
    const fetcher = vi.fn(async (_input: RequestInfo | URL, _init?: RequestInit) =>
      Response.json([{ id: 7, documentId: 'd7', url: 'https://bucket.example/a.png', name: 'a.png', mime: 'image/png', size: 1.2, hash: 'x', provider: 'aws-s3' }]),
    )
    const media = await uploadToStrapi([new File(['a'], 'a.png', { type: 'image/png' })], fetcher as typeof fetch)
    expect(media).toEqual([{ id: 7, documentId: 'd7', url: 'https://bucket.example/a.png', name: 'a.png', mime: 'image/png', size: 1.2 }])
    const [input, init] = fetcher.mock.calls[0]!
    expect(input).toBe('/api/strapi/upload')
    expect(init!.method).toBe('POST')
    expect((init!.body as FormData).getAll('files')).toHaveLength(1)

    const failing = vi.fn(async () => Response.json({ data: null, error: { status: 403, name: 'ForbiddenError', message: 'Forbidden' } }, { status: 403 }))
    await expect(uploadToStrapi([new File(['a'], 'a.png')], failing as typeof fetch)).rejects.toThrow('Forbidden')
  })

  it('puts Strapi validation errors on their fields and the rest on the form', async () => {
    let form: ReturnType<typeof useTypedForm<Input, Output>> | undefined
    render(<SignUpForm onSubmit={vi.fn()} onReady={(instance) => (form = instance)} />)
    act(() => {
      setStrapiErrors(form!, {
        data: null,
        error: {
          status: 400,
          name: 'ValidationError',
          message: '2 errors occurred',
          details: {
            errors: [
              { path: ['email'], message: 'Email already taken' },
              { path: ['captcha'], message: 'Captcha failed' },
            ],
          },
        },
      })
    })
    expect(await screen.findByText('Email already taken')).toBeTruthy()
    expect(screen.getByRole('alert').textContent).toBe('Captcha failed')
  })
})
