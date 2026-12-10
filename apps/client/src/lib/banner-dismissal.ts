import { createIsomorphicFn } from '@tanstack/react-start'
import { richTextToPlainText, toRichTextDoc } from '@cms/shared/rich-text'

/*
 * A dismissed announcement bar stays dismissed: a cookie holds a short hash
 * of the announcements it hid. The server render reads it, so a dismissed bar
 * is never rendered (no flash before hydration); when editors change or add
 * announcements the hash no longer matches and the bar comes back.
 * Not httpOnly: the browser writes it when the visitor dismisses the bar.
 */
export const BANNER_COOKIE = 'cms_banner_dismissed'
const ONE_YEAR = 60 * 60 * 24 * 365

export interface BannerContent {
  text?: string | null
  type?: string | null
}

/**
 * The announcements worth showing: those with some text (the rich-text field
 * can hold an empty document). A single object (a Strapi still on the schema
 * before the list, e.g. mid-deploy) counts as one.
 */
export function visibleAnnouncements<T extends BannerContent>(items: readonly T[] | T | null | undefined): T[] {
  const list: readonly T[] = Array.isArray(items) ? items : items ? [items as T] : []
  return list.filter((item) => !!richTextToPlainText(toRichTextDoc(item.text)))
}

/** FNV-1a (32-bit) of the shown announcements' types and texts (links included), base 36. */
export function bannerHash(items: readonly BannerContent[] | null | undefined): string {
  const content = JSON.stringify(visibleAnnouncements(items).map((item) => [item.type ?? '', item.text!.trim()]))
  let hash = 0x811c9dc5
  for (let i = 0; i < content.length; i++) {
    hash ^= content.charCodeAt(i)
    hash = Math.imul(hash, 0x01000193)
  }
  return (hash >>> 0).toString(36)
}

/** Whether the cookie's value hides these announcements. */
export function isBannerDismissed(cookie: string | null | undefined, items: readonly BannerContent[] | null | undefined) {
  return !!cookie && cookie === bannerHash(items)
}

function readCookie(header: string, name: string) {
  for (const pair of header.split(';')) {
    const [key, ...value] = pair.trim().split('=')
    if (key === name) return decodeURIComponent(value.join('='))
  }
  return null
}

/** The dismissal cookie: from the request on the server, from document.cookie in the browser. */
export const readBannerCookie = createIsomorphicFn()
  .server(async (): Promise<string | null> => {
    const { getCookie } = await import('@tanstack/react-start/server')
    return getCookie(BANNER_COOKIE) ?? null
  })
  .client(async (): Promise<string | null> => readCookie(document.cookie, BANNER_COOKIE))

/** Remembers that these announcements were dismissed, for a year. */
export function writeBannerCookie(hash: string) {
  const secure = window.location.protocol === 'https:' ? '; Secure' : ''
  document.cookie = `${BANNER_COOKIE}=${encodeURIComponent(hash)}; Path=/; Max-Age=${ONE_YEAR}; SameSite=Lax${secure}`
}
