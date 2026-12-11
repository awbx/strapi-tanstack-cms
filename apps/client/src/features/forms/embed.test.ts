// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'

import { embedScript, embedSourcePage, framePolicyFor, isFormEmbedPath, postToParent } from './embed'

const SITE = 'https://site.example'

/** Runs embed.js as if loaded by `<script src="https://site.example/forms/embed.js" data-form=…>`. */
function runEmbed(attributes: Record<string, string>, { async = false } = {}) {
  const script = document.createElement('script')
  script.setAttribute('src', `${SITE}/forms/embed.js`)
  for (const [name, value] of Object.entries(attributes)) script.setAttribute(name, value)
  document.body.appendChild(script)
  Object.defineProperty(document, 'currentScript', { value: async ? null : script, configurable: true })
  new Function(embedScript())()
  Object.defineProperty(document, 'currentScript', { value: null, configurable: true })
  return script
}

const frameOf = (script: HTMLScriptElement) => script.nextElementSibling as HTMLIFrameElement

function send(frame: HTMLIFrameElement | null, data: unknown, origin = SITE) {
  window.dispatchEvent(new MessageEvent('message', { data, origin, source: (frame?.contentWindow ?? null) as Window | null }))
}

afterEach(() => {
  document.body.innerHTML = ''
  vi.restoreAllMocks()
})

describe('embed.js (SPEC.md §16)', () => {
  it('puts an iframe of the form after the script, in its language, with the embedding page as source', () => {
    const frame = frameOf(runEmbed({ 'data-form': 'quote-request', 'data-locale': 'fr' }))
    expect(frame.tagName).toBe('IFRAME')
    const src = new URL(frame.src)
    expect(src.origin + src.pathname).toBe(`${SITE}/fr/forms/quote-request/embed`)
    expect(src.searchParams.get('source')).toBe(`${location.origin}${location.pathname}`)
    expect(frame.title).toBe('Form')
    expect(frame.height).toBe('600')
    expect(frame.width).toBe('100%')
    expect(frame.getAttribute('loading')).toBe('lazy')
  })

  it("passes an unlisted form's token, and ignores a script whose slug is not a slug", () => {
    const frame = frameOf(runEmbed({ 'data-form': 'survey', 'data-token': 'a b&c' }))
    expect(new URL(frame.src).searchParams.get('token')).toBe('a b&c')
    expect(runEmbed({ 'data-form': '../admin' }).nextElementSibling).toBeNull()
  })

  it('goes into data-target when given, and finds its script when loaded async', () => {
    const box = document.createElement('div')
    box.id = 'here'
    document.body.appendChild(box)
    runEmbed({ 'data-form': 'survey', 'data-target': '#here' }, { async: true })
    expect(box.querySelector('iframe[data-cms-form="survey"]')).toBeTruthy()
  })

  it('resizes its own iframe and takes the form title, from the site only', () => {
    const frame = frameOf(runEmbed({ 'data-form': 'quote-request' }))
    send(frame, { type: 'cms-form:height', slug: 'quote-request', height: 1234.2, title: 'Request a quote' })
    expect(frame.height).toBe('1235')
    expect(frame.title).toBe('Request a quote')
    // Another origin, another window, another kind of message, a silly height: ignored.
    send(frame, { type: 'cms-form:height', height: 10 }, 'https://evil.example')
    send(null, { type: 'cms-form:height', height: 10 })
    send(frame, { type: 'resize', height: 10 })
    send(frame, { type: 'cms-form:height', height: -5 })
    expect(frame.height).toBe('1235')
  })

  it('scrolls a new step into view when the frame is off screen', () => {
    const frame = frameOf(runEmbed({ 'data-form': 'quote-request' }))
    const scroll = vi.fn()
    frame.scrollIntoView = scroll
    vi.spyOn(frame, 'getBoundingClientRect').mockReturnValue({ top: -400 } as DOMRect)
    send(frame, { type: 'cms-form:step', slug: 'quote-request', step: 1 })
    expect(scroll).toHaveBeenCalled()
  })

  it('tells the page when the form was sent, on the script and on window', () => {
    const script = runEmbed({ 'data-form': 'quote-request' })
    const onScript = vi.fn()
    const onWindow = vi.fn()
    script.addEventListener('cms-form:submitted', (event) => onScript((event as CustomEvent).detail))
    window.addEventListener('cms-form:submitted', (event) => onWindow((event as CustomEvent).detail))
    send(frameOf(script), { type: 'cms-form:submitted', slug: 'quote-request', id: 'sub-1' })
    expect(onScript).toHaveBeenCalledWith({ slug: 'quote-request', id: 'sub-1' })
    expect(onWindow).toHaveBeenCalledTimes(1)
    expect(onWindow).toHaveBeenCalledWith({ slug: 'quote-request', id: 'sub-1' })
  })

  it('mounts each script once, even when loaded twice', () => {
    runEmbed({ 'data-form': 'a' })
    runEmbed({ 'data-form': 'b' })
    expect(document.querySelectorAll('iframe')).toHaveLength(2)
  })
})

describe('the embed page', () => {
  it('is framable by any site; other pages keep the site policy', () => {
    expect(isFormEmbedPath('/forms/survey/embed')).toBe(true)
    expect(isFormEmbedPath('/fr/forms/survey/embed')).toBe(true)
    expect(isFormEmbedPath('/forms/survey')).toBe(false)
    expect(framePolicyFor('/forms/survey/embed', "frame-ancestors 'self'")).toBe('frame-ancestors *')
    expect(framePolicyFor('/about', "frame-ancestors 'self'")).toBe("frame-ancestors 'self'")
  })

  it('names the embedding page as the source: ?source=, else the referrer, else itself (no query)', () => {
    expect(embedSourcePage('?source=https%3A%2F%2Fpartner.example%2Fjobs%3Fx%3D1', '', '/forms/a/embed')).toBe('https://partner.example/jobs')
    expect(embedSourcePage('', 'https://partner.example/contact?utm=1', '/forms/a/embed')).toBe('https://partner.example/contact')
    expect(embedSourcePage('?source=javascript%3Aalert(1)', '', '/forms/a/embed')).toBe('/forms/a/embed')
  })

  it('posts to its parent only inside a frame', () => {
    const post = vi.fn()
    postToParent({ type: 'cms-form:height', slug: 's', height: 10 })
    const parent = vi.spyOn(window, 'parent', 'get').mockReturnValue({ postMessage: post } as unknown as Window)
    postToParent({ type: 'cms-form:submitted', slug: 's', id: 'x' })
    expect(post).toHaveBeenCalledWith({ type: 'cms-form:submitted', slug: 's', id: 'x' }, '*')
    parent.mockRestore()
  })
})
