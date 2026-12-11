// @vitest-environment jsdom
import { addElement, condition, setRequiredWhen, setRule } from '@cms/forms'
import { queryOptions } from '@tanstack/react-query'
import { act, cleanup, configure, fireEvent, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { allFieldsSite } from './all-fields.fixture'
import { FormApiError } from './api'
import { draftKey } from './model'
import { show, small, tr as t } from './testing'

configure({ asyncUtilTimeout: 3000 })

const submitForm = vi.fn()
const startForm = vi.fn()
const uploadFormFile = vi.fn()

// The network side of the renderer (./api): submissions, uploads and collection options are fakes.
vi.mock('./api', async (importOriginal) => {
  const actual = await importOriginal<typeof import('./api')>()
  return {
    ...actual,
    submitForm: (...args: unknown[]) => submitForm(...args),
    startForm: (...args: unknown[]) => startForm(...args),
    uploadFormFile: (...args: unknown[]) => uploadFormFile(...args),
    formQueries: {
      ...actual.formQueries,
      options: (slug: string, field: string, locale?: string, q?: string) =>
        queryOptions({
          queryKey: ['forms', 'options', slug, field, locale ?? null, q ?? ''],
          queryFn: async () => [
            { value: 'evt-1', label: 'Open day' },
            { value: 'evt-2', label: 'Workshop' },
          ],
        }),
    },
  }
})

const next = () => fireEvent.click(screen.getByRole('button', { name: 'Next' }))
/** The step's title (the heading that takes the focus when the step changes). */
const stepHeading = () => document.querySelector('h2[tabindex="-1"]')?.textContent

/** Fills the first step of the all-fields form (name and email are required). */
function fillFirstStep() {
  fireEvent.change(screen.getByLabelText(/^First name/), { target: { value: 'Ada' } })
  fireEvent.change(screen.getByLabelText(/^Last name/), { target: { value: 'Lovelace' } })
  fireEvent.change(screen.getByLabelText(/^Email/), { target: { value: 'ada@example.com' } })
}

beforeEach(() => {
  window.localStorage.clear()
  window.history.replaceState(null, '', '/forms/all-fields')
  submitForm.mockReset()
  startForm.mockReset()
  uploadFormFile.mockReset()
})

afterEach(() => cleanup())

describe('text fields and steps', () => {
  it('shows the first step with its progress, labels and required marks', () => {
    show(allFieldsSite())
    expect(stepHeading()).toBe('Text')
    expect(screen.getAllByText(/Step 1 of 8: Text/).length).toBeGreaterThan(0)
    for (const label of ['Nickname', 'Short bio', 'Website', 'PIN', 'Phone']) expect(screen.getByLabelText(new RegExp(`^${label}`))).toBeTruthy()
    expect(screen.getByLabelText(/^Email/).getAttribute('type')).toBe('email')
    expect(screen.getByText('How we greet you.')).toBeTruthy()
    // The heading and paragraph of the step.
    expect(screen.getByRole('heading', { name: 'About you' })).toBeTruthy()
  })

  it('validates the step on Next: errors on the fields, a summary, focus on the first one', async () => {
    show(allFieldsSite())
    next()
    expect(await screen.findByRole('alert')).toBeTruthy()
    expect(stepHeading()).toBe('Text')
    const email = screen.getByLabelText(/^Email/)
    expect(email.getAttribute('aria-invalid')).toBe('true')
    await waitFor(() => expect(document.activeElement).toBe(screen.getByLabelText(/^First name/)))
    // An answer clears its error as it is typed.
    fireEvent.change(email, { target: { value: 'ada@example.com' } })
    await waitFor(() => expect(email.getAttribute('aria-invalid')).toBeNull())
  })

  it('says it in French for a French form', async () => {
    show(allFieldsSite('fr'))
    fireEvent.click(screen.getByRole('button', { name: 'Suivant' }))
    expect((await screen.findAllByText('Ce champ est obligatoire.')).length).toBeGreaterThan(0)
  })

  it('goes forward and back, keeping the answers, and reports the start once', async () => {
    show(allFieldsSite())
    fillFirstStep()
    next()
    await waitFor(() => expect(stepHeading()).toBe('Numbers'))
    fireEvent.click(screen.getByRole('button', { name: 'Back' }))
    await waitFor(() => expect(stepHeading()).toBe('Text'))
    expect((screen.getByLabelText(/^Email/) as HTMLInputElement).value).toBe('ada@example.com')
    expect(startForm).toHaveBeenCalledTimes(1)
  })
})

describe('numbers, calculations and piping', () => {
  it('computes the total as the answers change', async () => {
    show(allFieldsSite())
    fillFirstStep()
    next()
    await waitFor(() => expect(stepHeading()).toBe('Numbers'))
    fireEvent.change(screen.getByLabelText(/^Quantity/), { target: { value: '2' } })
    fireEvent.change(screen.getByLabelText(/^Budget/), { target: { value: '100' } })
    await waitFor(() => expect(document.querySelector('[data-calculated="total"]')!.textContent).toMatch(/150/))
  })

  it('shows a field’s own message for a pattern, in the form’s language, and date limits as picker bounds', async () => {
    const site = small(
      [['shortText', 'siret'], ['date', 'visit']],
      (definition) => {
        const properties = definition.schema.properties!
        properties.siret = { ...properties.siret, pattern: '^[0-9]{14}$', 'x-cms': { ...properties.siret['x-cms'], messages: { pattern: t('Enter a valid SIRET number', 'Saisissez un numéro SIRET valide') } } }
        properties.visit = { ...properties.visit, 'x-cms': { ...properties.visit['x-cms'], minDate: '2026-01-01', maxDate: '2026-12-31' } }
        return definition
      },
      {},
      'fr',
    )
    show(site)
    fireEvent.change(screen.getByLabelText(/^siret/), { target: { value: '123' } })
    fireEvent.click(screen.getByRole('button', { name: /Envoyer/ }))
    expect(await screen.findAllByText('Saisissez un numéro SIRET valide')).not.toHaveLength(0)
    expect(screen.getByLabelText(/^visit/).getAttribute('min')).toBe('2026-01-01')
    expect(screen.getByLabelText(/^visit/).getAttribute('max')).toBe('2026-12-31')
  })

  it('pipes answers into texts', () => {
    const site = small([['shortText', 'first']], (definition) => {
      return addElement(definition, 'paragraph', { text: t('Hello {{first}}!', 'Bonjour {{first}} !') }).definition
    })
    show(site)
    fireEvent.change(screen.getByLabelText(/^first/), { target: { value: '<b>Ada</b>' } })
    // Plain text: the markup is shown, not interpreted.
    expect(screen.getByText('Hello <b>Ada</b>!')).toBeTruthy()
  })
})

describe('choices and conditions', () => {
  async function toChoices() {
    show(allFieldsSite())
    fillFirstStep()
    next()
    await waitFor(() => expect(stepHeading()).toBe('Numbers'))
    next()
    await waitFor(() => expect(stepHeading()).toBe('Dates'))
    next()
    await waitFor(() => expect(stepHeading()).toBe('Choices'))
  }

  it('shows a field when its condition holds, and requires it then', async () => {
    await toChoices()
    expect(screen.queryByLabelText(/^Details/)).toBeNull()
    fireEvent.click(within(screen.getByRole('group', { name: /Tell us more/ })).getByLabelText('Yes'))
    expect(await screen.findByLabelText(/^Details/)).toBeTruthy()
    next()
    await waitFor(() => expect(screen.getByLabelText(/^Details/).getAttribute('aria-invalid')).toBe('true'))
  })

  it('takes a free answer for "Other…"', async () => {
    await toChoices()
    const plan = screen.getByLabelText(/^Plan/) as HTMLSelectElement
    fireEvent.change(plan, { target: { value: plan.options[plan.options.length - 1]!.value } })
    const other = await screen.findByPlaceholderText('Please specify')
    fireEvent.change(other, { target: { value: 'Enterprise' } })
    expect((other as HTMLInputElement).value).toBe('Enterprise')
  })

  it('skips the extras step unless the plan is Pro', async () => {
    await toChoices()
    const plan = screen.getByLabelText(/^Plan/) as HTMLSelectElement
    fireEvent.change(plan, { target: { value: 'basic' } })
    await waitFor(() => expect(screen.getAllByText(/Step 4 of 8: Choices/).length).toBeGreaterThan(0))
    fireEvent.change(plan, { target: { value: 'pro' } })
    await waitFor(() => expect(screen.getAllByText(/Step 4 of 9: Choices/).length).toBeGreaterThan(0))
    next()
    await waitFor(() => expect(stepHeading()).toBe('Pro extras'))
    fireEvent.click(screen.getByRole('button', { name: 'Back' }))
    await waitFor(() => expect(stepHeading()).toBe('Choices'))
    fireEvent.change(screen.getByLabelText(/^Plan/), { target: { value: 'basic' } })
    next()
    await waitFor(() => expect(stepHeading()).toBe('Survey'))
  })

  it('lists radio, checkbox and image choices as labelled controls', async () => {
    await toChoices()
    expect(within(screen.getByRole('group', { name: /^Size/ })).getAllByRole('radio')).toHaveLength(4)
    expect(within(screen.getByRole('group', { name: /^Days/ })).getAllByRole('checkbox')).toHaveLength(2)
    expect(screen.getByRole('img', { name: 'A red swatch' })).toBeTruthy()
  })
})

describe('survey fields', () => {
  it('reorders a ranking with the keyboard buttons and says so', async () => {
    const site = small([['ranking', 'priorities', { options: [{ value: 'a', label: t('Price') }, { value: 'b', label: t('Speed') }] }]])
    show(site)
    fireEvent.click(screen.getByRole('button', { name: 'Move Speed up' }))
    await waitFor(() => expect([...document.querySelectorAll('[data-rank-item]')].map((item) => item.getAttribute('data-rank-item'))).toEqual(['b', 'a']))
    expect(screen.getByText('Speed: position 1 of 2.')).toBeTruthy()
  })

  it('answers a matrix row by row, and a rating', async () => {
    const site = small([
      ['matrix', 'aspects', { rows: [{ value: 'speed', label: t('Speed') }, { value: 'quality', label: t('Quality') }], columns: [{ value: '1', label: t('Poor') }, { value: '2', label: t('Good') }] }],
      ['rating', 'stars'],
    ])
    submitForm.mockResolvedValue({ id: 's1', success: { type: 'message', message: 'Done' } })
    show(site)
    fireEvent.click(screen.getByRole('radio', { name: 'Speed Good' }))
    fireEvent.click(screen.getByRole('radio', { name: '4 stars' }))
    fireEvent.click(screen.getByRole('button', { name: 'Submit' }))
    await waitFor(() => expect(submitForm).toHaveBeenCalled())
    expect(submitForm.mock.calls[0]![1].answers).toMatchObject({ aspects: { speed: '2' }, stars: 4 })
  })
})

describe('files', () => {
  it('uploads a chosen file, lists it and removes it', async () => {
    uploadFormFile.mockResolvedValue({ ref: 'ref-1', name: 'cv.pdf', size: 2048, type: 'application/pdf' })
    const site = small([['file', 'cv', { accept: ['application/pdf'], maxItems: 2 }]])
    const { container } = show(site)
    const input = container.querySelector('input[type="file"]') as HTMLInputElement
    fireEvent.change(input, { target: { files: [new File(['%PDF-1.4'], 'cv.pdf', { type: 'application/pdf' })] } })
    await waitFor(() => expect(uploadFormFile).toHaveBeenCalled())
    expect(uploadFormFile.mock.calls[0]![1]).toMatchObject({ field: 'cv', name: 'cv.pdf' })
    expect(await screen.findByText('cv.pdf uploaded.')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Remove cv.pdf' }))
    await waitFor(() => expect(screen.queryByText('cv.pdf')).toBeNull())
  })

  it('sends the upload ticket of the start call, and asks a new one once when it is refused', async () => {
    startForm.mockResolvedValueOnce({ uploadToken: 'ticket-1', expiresAt: Date.now() + 3600_000 }).mockResolvedValueOnce({ uploadToken: 'ticket-2', expiresAt: Date.now() + 3600_000 })
    const { FormApiError } = await import('./api')
    uploadFormFile.mockRejectedValueOnce(new FormApiError('Start again', 403, 'START_REQUIRED')).mockResolvedValueOnce({ ref: 'ref-1', name: 'cv.pdf', size: 2048, type: 'application/pdf' })
    const { container } = show(small([['file', 'cv', { accept: ['application/pdf'] }]]))
    fireEvent.change(container.querySelector('input[type="file"]')!, { target: { files: [new File(['%PDF-1.4'], 'cv.pdf', { type: 'application/pdf' })] } })
    expect(await screen.findByText('cv.pdf uploaded.')).toBeTruthy()
    expect(uploadFormFile.mock.calls.map((call) => (call[1] as { uploadToken?: string }).uploadToken)).toEqual(['ticket-1', 'ticket-2'])
    expect(startForm).toHaveBeenCalledTimes(2)
  })

  it('refuses a type the field does not accept, before uploading', async () => {
    const site = small([['file', 'cv', { accept: ['application/pdf'] }]])
    const { container } = show(site)
    fireEvent.change(container.querySelector('input[type="file"]')!, { target: { files: [new File(['MZ'], 'run.exe', { type: 'application/x-msdownload' })] } })
    expect(await screen.findByText('run.exe is not an accepted type of file.')).toBeTruthy()
    expect(uploadFormFile).not.toHaveBeenCalled()
  })
})

describe('repeatable groups', () => {
  it('adds and removes items with numbered headings', async () => {
    show(allFieldsSite('en', { form: (() => { const site = small([['repeater', 'guests', { maxItems: 2 }]]); return site.form })() }))
    expect(screen.getByText('None added yet.')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: /Add/ }))
    expect(await screen.findByRole('heading', { name: 'guests 1' })).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: /Add/ }))
    expect(await screen.findByRole('heading', { name: 'guests 2' })).toBeTruthy()
    expect((screen.getByRole('button', { name: /Add/ }) as HTMLButtonElement).disabled).toBe(true)
    fireEvent.click(screen.getByRole('button', { name: 'Remove: guests 2' }))
    await waitFor(() => expect(screen.queryByRole('heading', { name: 'guests 2' })).toBeNull())
  })
})

describe('sending', () => {
  const contact = () =>
    small(
      [
        ['shortText', 'first', { required: true }],
        ['yesNo', 'more'],
        ['longText', 'details'],
        ['hidden', 'campaign', { prefill: { param: 'utm_campaign' } }],
      ],
      (definition) => {
        const path = [2]
        return setRequiredWhen(setRule(definition, path, { effect: 'SHOW', condition: condition('more', 'isTrue') }), path, condition('more', 'isTrue'))
      },
    )

  it('sends the answers with the spam signals, then shows the piped success message', async () => {
    window.history.replaceState(null, '', '/forms/small?utm_campaign=spring')
    submitForm.mockResolvedValue({ id: 's1', success: { type: 'message', message: 'Thanks Ada' } })
    const onSubmitted = vi.fn()
    show(contact(), { onSubmitted })
    fireEvent.change(screen.getByLabelText(/^first/), { target: { value: 'Ada' } })
    fireEvent.click(screen.getByRole('button', { name: 'Submit' }))
    expect(await screen.findByText('Thanks Ada')).toBeTruthy()
    const [slug, input] = submitForm.mock.calls[0]!
    expect(slug).toBe('small')
    expect(input).toMatchObject({ answers: { first: 'Ada', campaign: 'spring' }, locale: 'en', version: 1, website: '', sourcePage: '/forms/small' })
    expect(input.elapsedMs).toBeGreaterThanOrEqual(0)
    expect(onSubmitted).toHaveBeenCalledWith({ type: 'message', message: 'Thanks Ada' }, 's1')
  })

  it('leaves out the answers of hidden fields', async () => {
    submitForm.mockResolvedValue({ id: 's1', success: { type: 'message', message: 'ok' } })
    show(contact())
    fireEvent.change(screen.getByLabelText(/^first/), { target: { value: 'Ada' } })
    fireEvent.click(screen.getByLabelText('Yes'))
    fireEvent.change(await screen.findByLabelText(/^details/), { target: { value: 'More' } })
    fireEvent.click(screen.getByLabelText('No'))
    fireEvent.click(screen.getByRole('button', { name: 'Submit' }))
    await waitFor(() => expect(submitForm).toHaveBeenCalled())
    expect(submitForm.mock.calls[0]![1].answers).toEqual({ first: 'Ada', more: false })
  })

  it('shows the server field errors, and the closed notice when the form filled up meanwhile', async () => {
    submitForm.mockRejectedValueOnce(new FormApiError('Invalid', 400, 'VALIDATION', [{ path: ['first'], message: 'Too short.' }]))
    show(contact())
    fireEvent.change(screen.getByLabelText(/^first/), { target: { value: 'A' } })
    fireEvent.click(screen.getByRole('button', { name: 'Submit' }))
    expect(await screen.findByText('Too short.')).toBeTruthy()
    submitForm.mockRejectedValueOnce(new FormApiError('Full', 409, 'FULL'))
    fireEvent.click(screen.getByRole('button', { name: 'Submit' }))
    expect(await screen.findByRole('heading', { name: 'This form is full' })).toBeTruthy()
  })

  it('offers "submit another" with a fresh form', async () => {
    submitForm.mockResolvedValue({ id: 's1', success: { type: 'another', message: 'Got it', anotherLabel: 'Answer again' } })
    show(contact())
    fireEvent.change(screen.getByLabelText(/^first/), { target: { value: 'Ada' } })
    fireEvent.click(screen.getByRole('button', { name: 'Submit' }))
    fireEvent.click(await screen.findByRole('button', { name: 'Answer again' }))
    expect(((await screen.findByLabelText(/^first/)) as HTMLInputElement).value).toBe('')
  })
})

describe('resume', () => {
  it('keeps the answers in the browser, restores them after a reload, forgets them once sent', async () => {
    const site = small([['shortText', 'first', { required: true }], ['password', 'pin']])
    const first = show(site)
    fireEvent.change(screen.getByLabelText(/^first/), { target: { value: 'Ada' } })
    fireEvent.change(screen.getByLabelText(/^pin/), { target: { value: '1234' } })
    await waitFor(() => expect(window.localStorage.getItem(draftKey('small', 1))).toContain('Ada'), { timeout: 2000 })
    // Passwords never go to the browser's storage.
    expect(window.localStorage.getItem(draftKey('small', 1))).not.toContain('1234')
    first.unmount()

    show(site)
    expect(await screen.findByText('We restored the answers you started earlier.')).toBeTruthy()
    expect((screen.getByLabelText(/^first/) as HTMLInputElement).value).toBe('Ada')
    submitForm.mockResolvedValue({ id: 's1', success: { type: 'message', message: 'ok' } })
    fireEvent.click(screen.getByRole('button', { name: 'Submit' }))
    await screen.findByText('ok')
    expect(window.localStorage.getItem(draftKey('small', 1))).toBeNull()
  })

  it('"Start over" clears the restored answers', async () => {
    window.localStorage.setItem(draftKey('small', 1), JSON.stringify({ values: { first: 'Old' }, step: 0, files: {}, savedAt: Date.now() }))
    show(small([['shortText', 'first']]))
    fireEvent.click(await screen.findByRole('button', { name: 'Start over' }))
    await waitFor(() => expect((screen.getByLabelText(/^first/) as HTMLInputElement).value).toBe(''))
    expect(window.localStorage.getItem(draftKey('small', 1))).toBeNull()
  })
})

describe('availability', () => {
  it.each([
    ['closed', 'This form is closed'],
    ['full', 'This form is full'],
    ['scheduled', 'This form is not open yet'],
  ] as const)('shows the closed message instead of the fields when %s', (availability, title) => {
    show(allFieldsSite('en', { availability, closedMessage: 'See you next year.', opensAt: '2027-01-10T09:00:00.000Z' }))
    expect(screen.getByRole('heading', { name: title })).toBeTruthy()
    expect(screen.getByText('See you next year.')).toBeTruthy()
    expect(screen.queryByRole('button', { name: 'Next' })).toBeNull()
  })
})

// Keep act() warnings out of the output when a test ends during a debounce.
afterEach(async () => {
  await act(async () => undefined)
})
