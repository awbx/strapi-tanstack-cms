// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'

import { embedScript, EMBED_MESSAGE_SOURCE, framePolicyFor, isFormEmbedPath, postToParent } from './embed'

const SITE = 'https://site.example'

/** Runs embed.js as if loaded by `<script src="https://site.example/forms/embed.js" data-form=…>`. */
function runEmbed(attributes: Record<string, string>) {
  const script = document.createElement('script')
  script.setAttribute('src', `${SITE}/forms/embed.js`)
  for (const [name, value] of Object.entries(attributes)) script.setAttribute(name, value)
  document.body.appendChild(script)
  Object.defineProperty(document, 'currentScript', { value: script, configurable: true })
  new Function(embedScript())()
  Object.defineProperty(document, 'currentScript', { value: null, configurable: true })
  return script
}

function send(frame: HTMLIFrameElement | null, data: unknown, origin = SITE) {
  window.dispatchEvent(new MessageEvent('message', { data, origin, source: (frame?.contentWindow ?? null) as Window | null }))
}

afterEach(() => {
  document.body.innerHTML = ''
  vi.restoreAllMocks()
})

describe('embed.js', () => {
  it('puts an iframe of the form after the script, in its language, with its title', () => {
    const script = runEmbed({ 'data-form': 'quote-request', 'data-locale': 'fr', 'data-title': 'Devis' })
    const frame = script.nextElementSibling as HTMLIFrameElement
    expect(frame.tagName).toBe('IFRAME')
    expect(frame.src).toBe(`${SITE}/fr/forms/quote-request/embed`)
    expect(frame.title).toBe('Devis')
    expect(frame.height).toBe('720')
  })

  it("passes an unlisted form's token, and ignores a script whose slug is not a slug", () => {
    const script = runEmbed({ 'data-form': 'survey', 'data-token': 'a b&c' })
    expect((script.nextElementSibling as HTMLIFrameElement).src).toBe(`${SITE}/forms/survey/embed?token=a%20b%26c`)
    const bad = runEmbed({ 'data-form': '../admin' })
    expect(bad.nextElementSibling).toBeNull()
  })

  it('resizes its own iframe on a message from the site, and nothing else', () => {
    const script = runEmbed({ 'data-form': 'quote-request' })
    const frame = script.nextElementSibling as HTMLIFrameElement
    send(frame, { source: EMBED_MESSAGE_SOURCE, type: 'resize', slug: 'quote-request', height: 1234.2 })
    expect(frame.height).toBe('1235')
    // Another origin, another window, another kind of message: ignored.
    send(frame, { source: EMBED_MESSAGE_SOURCE, type: 'resize', height: 10 }, 'https://evil.example')
    send(null, { source: EMBED_MESSAGE_SOURCE, type: 'resize', height: 10 })
    send(frame, { source: 'other', type: 'resize', height: 10 })
    send(frame, { source: EMBED_MESSAGE_SOURCE, type: 'resize', height: -5 })
    expect(frame.height).toBe('1235')
  })

  it('tells the page when the form was sent', () => {
    const script = runEmbed({ 'data-form': 'quote-request' })
    const frame = script.nextElementSibling as HTMLIFrameElement
    const submitted = vi.fn()
    document.addEventListener('cms-form:submitted', (event) => submitted((event as CustomEvent).detail))
    send(frame, { source: EMBED_MESSAGE_SOURCE, type: 'submitted', slug: 'quote-request' })
    expect(submitted).toHaveBeenCalledWith({ slug: 'quote-request' })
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

  it('posts to its parent only inside a frame', () => {
    const post = vi.fn()
    postToParent({ type: 'resize', slug: 's', height: 10 })
    const parent = vi.spyOn(window, 'parent', 'get').mockReturnValue({ postMessage: post } as unknown as Window)
    postToParent({ type: 'submitted', slug: 's' })
    expect(post).toHaveBeenCalledWith({ source: EMBED_MESSAGE_SOURCE, type: 'submitted', slug: 's' }, '*')
    parent.mockRestore()
  })
})
