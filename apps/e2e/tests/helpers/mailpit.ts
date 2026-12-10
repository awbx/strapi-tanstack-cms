import { expect } from '@playwright/test'

import { MAILPIT_URL } from './env'

/*
 * Mailpit's HTTP API (https://mailpit.axllent.org/docs/api-v1/): every email
 * Strapi sends in the E2E stack lands there.
 */

interface MessageSummary {
  ID: string
  Subject: string
  Created: string
}

interface Message extends MessageSummary {
  Text: string
  HTML: string
  To: Array<{ Address: string }>
  ReplyTo: Array<{ Address: string }>
}

async function getJson<T>(path: string): Promise<T> {
  const response = await fetch(`${MAILPIT_URL}${path}`)
  if (!response.ok) throw new Error(`Mailpit ${path}: ${response.status}`)
  return (await response.json()) as T
}

const decodeEntities = (value: string) =>
  value.replace(/&amp;/g, '&').replace(/&#x3D;/gi, '=').replace(/&#61;/g, '=').replace(/&quot;/g, '"')

/** The links of a message, from its text and HTML parts. */
const linksOf = (message: Message) =>
  [...`${message.Text}\n${decodeEntities(message.HTML)}`.matchAll(/https?:\/\/[^\s"'<>]+/g)].map((match) => match[0])

/**
 * Waits for the newest email to `to` with a link matching `pattern`, and
 * returns that link.
 */
export async function linkFromMail(to: string, pattern: RegExp, timeout = 30_000): Promise<string> {
  let link: string | undefined
  await expect
    .poll(
      async () => {
        const query = encodeURIComponent(`to:"${to}"`)
        const { messages } = await getJson<{ messages: MessageSummary[] }>(`/api/v1/search?query=${query}&limit=10`)
        for (const summary of messages) {
          const message = await getJson<Message>(`/api/v1/message/${summary.ID}`)
          link = linksOf(message).find((url) => pattern.test(url))
          if (link) return true
        }
        return false
      },
      { timeout, message: `an email to ${to} with a link matching ${pattern}` },
    )
    .toBe(true)
  return link!
}

/** The headers of a message, by name (each with its values). */
export async function headersOf(message: MessageSummary): Promise<Record<string, string[]>> {
  return getJson<Record<string, string[]>>(`/api/v1/message/${message.ID}/headers`)
}

/** Waits for the newest email to `to` whose subject contains `subject`, and returns it. */
export async function mailTo(to: string, subject: string, timeout = 30_000): Promise<Message> {
  let found: Message | undefined
  await expect
    .poll(
      async () => {
        const query = encodeURIComponent(`to:"${to}" subject:"${subject}"`)
        const { messages } = await getJson<{ messages: MessageSummary[] }>(`/api/v1/search?query=${query}&limit=1`)
        if (messages[0]) found = await getJson<Message>(`/api/v1/message/${messages[0].ID}`)
        return Boolean(found)
      },
      { timeout, message: `an email to ${to} about "${subject}"` },
    )
    .toBe(true)
  return found!
}
