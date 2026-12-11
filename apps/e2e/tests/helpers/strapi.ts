import { expect } from '@playwright/test'

import { STRAPI_ADMIN, STRAPI_URL } from './env'

async function call<T>(method: string, path: string, { token, body }: { token?: string; body?: unknown } = {}) {
  const response = await fetch(`${STRAPI_URL}${path}`, {
    method,
    headers: {
      ...(body !== undefined && { 'content-type': 'application/json' }),
      ...(token && { authorization: `Bearer ${token}` }),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  })
  const text = await response.text()
  return { status: response.status, body: (text ? JSON.parse(text) : null) as T }
}

/**
 * The last code the console SMS adapter "sent" to `phoneNumber`
 * (`GET /api/auth/phone/dev/last-otp`, only with AUTH_DEV_OTP=true outside
 * production).
 */
export async function lastOtp(phoneNumber: string): Promise<string> {
  let code = ''
  await expect
    .poll(
      async () => {
        const res = await call<{ code?: string }>('GET', `/api/auth/phone/dev/last-otp?phoneNumber=${encodeURIComponent(phoneNumber)}`)
        code = res.body?.code ?? ''
        return res.status
      },
      { message: `an OTP sent to ${phoneNumber}` },
    )
    .toBe(200)
  return code
}

let adminToken: string | undefined

/** A Strapi admin panel token: registers the first admin of a fresh database, else signs in. */
async function admin(): Promise<string> {
  if (adminToken) return adminToken
  const { email, password } = STRAPI_ADMIN
  const registered = await call<{ data?: { token: string } }>('POST', '/admin/register-admin', {
    body: { email, password, firstname: 'E2E', lastname: 'Admin' },
  })
  const res = registered.body?.data?.token
    ? registered
    : await call<{ data?: { token: string } }>('POST', '/admin/login', { body: { email, password } })
  if (!res.body?.data?.token) throw new Error(`Strapi admin sign-in failed: ${res.status} ${JSON.stringify(res.body)}`)
  adminToken = res.body.data.token
  return adminToken
}
// workflow-example:begin

/**
 * Moves a workflow-example request as staff would in the admin panel
 * (`POST /workflow-example/requests/:documentId/transition`, admin API).
 */
export async function transitionRequest(documentId: string, to: string, note?: string) {
  const token = await admin()
  const res = await call('POST', `/workflow-example/requests/${documentId}/transition`, { token, body: { to, ...(note && { note }) } })
  if (res.status !== 200) throw new Error(`transition to ${to} failed: ${res.status} ${JSON.stringify(res.body)}`)
}

/** A staff comment on a workflow-example request (admin API). */
export async function staffComment(documentId: string, body: string) {
  const token = await admin()
  const res = await call('POST', `/workflow-example/requests/${documentId}/comments`, { token, body: { body } })
  if (res.status !== 201) throw new Error(`staff comment failed: ${res.status} ${JSON.stringify(res.body)}`)
}
// workflow-example:end

const USER_UID = 'plugin::users-permissions.user'

/**
 * Gives the user with `email` the users-permissions role `roleType` (e.g.
 * `reviewer`, synced from @cms/shared/auth-access), through the admin
 * panel's own API, as an editor would.
 */
export async function setUserRole(email: string, roleType: string) {
  const token = await admin()
  const roles = await call<{ roles: Array<{ id: number; type: string }> }>('GET', '/users-permissions/roles', { token })
  const role = roles.body.roles?.find((r) => r.type === roleType)
  if (!role) throw new Error(`no role "${roleType}": ${JSON.stringify(roles.body)}`)

  const query = `filters[$and][0][email][$eq]=${encodeURIComponent(email)}`
  const users = await call<{ results: Array<{ documentId: string }> }>(
    'GET',
    `/content-manager/collection-types/${USER_UID}?${query}`,
    { token },
  )
  const user = users.body.results?.[0]
  if (!user) throw new Error(`no user ${email}: ${JSON.stringify(users.body)}`)

  const updated = await call('PUT', `/content-manager/collection-types/${USER_UID}/${user.documentId}`, {
    token,
    body: { role: { connect: [{ id: role.id }] } },
  })
  if (updated.status !== 200) throw new Error(`role update failed: ${updated.status} ${JSON.stringify(updated.body)}`)
}

const ARTICLE_UID = 'api::article.article'

/**
 * A published article whose body is `content` (Tiptap JSON), created through
 * the admin panel's API as an editor would (once: kept when it exists).
 */
export async function publishArticle(title: string, slug: string, content: unknown) {
  const token = await admin()
  const base = `/content-manager/collection-types/${ARTICLE_UID}`
  const existing = await call<{ results?: Array<{ documentId: string }> }>(
    'GET',
    `${base}?filters[$and][0][slug][$eq]=${encodeURIComponent(slug)}`,
    { token },
  )
  if (existing.body.results?.length) return
  const created = await call<{ data?: { documentId: string } }>('POST', base, {
    token,
    body: { title, slug, excerpt: title, content: JSON.stringify(content) },
  })
  const documentId = created.body.data?.documentId
  if (!documentId) throw new Error(`article create failed: ${created.status} ${JSON.stringify(created.body)}`)
  const published = await call('POST', `${base}/${documentId}/actions/publish`, { token, body: {} })
  if (published.status !== 200) throw new Error(`article publish failed: ${published.status} ${JSON.stringify(published.body)}`)
}

/** A redirect, through the admin panel's API (kept when one already has this `from`). */
export async function ensureRedirect(data: { from: string; to?: string; type: 'permanent_301' | 'temporary_302' | 'gone_410' }) {
  const token = await admin()
  const base = '/content-manager/collection-types/api::redirect.redirect'
  const existing = await call<{ results?: unknown[] }>('GET', `${base}?filters[$and][0][from][$eq]=${encodeURIComponent(data.from)}`, { token })
  if (existing.body.results?.length) return
  const created = await call('POST', base, { token, body: data })
  if (created.status !== 201 && created.status !== 200) throw new Error(`redirect create failed: ${created.status} ${JSON.stringify(created.body)}`)
}

/**
 * Renames a published article (the admin panel's API, as an editor would:
 * save the new slug, then publish). Strapi adds `old → new` to its redirects.
 */
export async function renameArticle(slug: string, newSlug: string) {
  const token = await admin()
  const base = `/content-manager/collection-types/${ARTICLE_UID}`
  const found = await call<{ results?: Array<{ documentId: string }> }>('GET', `${base}?filters[$and][0][slug][$eq]=${encodeURIComponent(slug)}`, { token })
  const documentId = found.body.results?.[0]?.documentId
  if (!documentId) throw new Error(`no article ${slug}: ${JSON.stringify(found.body)}`)
  const saved = await call('PUT', `${base}/${documentId}`, { token, body: { slug: newSlug } })
  if (saved.status !== 200) throw new Error(`article rename failed: ${saved.status} ${JSON.stringify(saved.body)}`)
  const published = await call('POST', `${base}/${documentId}/actions/publish`, { token, body: {} })
  if (published.status !== 200) throw new Error(`article publish failed: ${published.status} ${JSON.stringify(published.body)}`)
}

const SHARED_SECTION_UID = 'api::shared-section.shared-section'

/**
 * Sets the title of the first section of the shared section `name` in
 * `locale` and publishes it, through the admin panel's API as an editor
 * would. Returns the title it had.
 */
export async function setSharedSectionTitle(name: string, locale: string, title: string): Promise<string> {
  const token = await admin()
  const base = `/content-manager/collection-types/${SHARED_SECTION_UID}`
  const found = await call<{ results?: Array<{ documentId: string }> }>(
    'GET',
    `${base}?filters[$and][0][name][$eq]=${encodeURIComponent(name)}&locale=${locale}`,
    { token },
  )
  const documentId = found.body.results?.[0]?.documentId
  if (!documentId) throw new Error(`no shared section "${name}": ${found.status} ${JSON.stringify(found.body)}`)

  type Section = { __component: string; title?: string; [key: string]: unknown }
  const current = await call<{ data?: { sections?: Section[] } }>('GET', `${base}/${documentId}?locale=${locale}`, { token })
  const sections = current.body.data?.sections
  if (!sections?.length) throw new Error(`shared section "${name}" (${locale}) has no sections: ${JSON.stringify(current.body)}`)
  const previous = sections[0]!.title ?? ''

  const updated = await call('PUT', `${base}/${documentId}?locale=${locale}`, {
    token,
    body: { sections: [{ ...sections[0], title }, ...sections.slice(1)] },
  })
  if (updated.status !== 200) throw new Error(`shared section update failed: ${updated.status} ${JSON.stringify(updated.body)}`)
  const published = await call('POST', `${base}/${documentId}/actions/publish?locale=${locale}`, { token, body: {} })
  if (published.status !== 200) throw new Error(`shared section publish failed: ${published.status} ${JSON.stringify(published.body)}`)
  return previous
}

const ENTRY_META = new Set(['id', 'documentId', 'createdAt', 'updatedAt', 'publishedAt', 'createdBy', 'updatedBy', 'locale', 'localizations'])

/**
 * Saves an entry in the admin panel's edit view, as an editor would: reads it
 * and PUTs it back whole with `changes` (Content Manager admin API). Returns
 * the saved entry; throws with Strapi's answer otherwise.
 */
export async function saveInAdmin(uid: string, filters: Record<string, string>, changes: Record<string, unknown>) {
  const token = await admin()
  const base = `/content-manager/collection-types/${uid}`
  const query = Object.entries(filters)
    .map(([field, value], i) => `filters[$and][${i}][${field}][$eq]=${encodeURIComponent(value)}`)
    .join('&')
  const found = await call<{ results?: Array<Record<string, unknown> & { documentId: string }> }>('GET', `${base}?${query}`, { token })
  const entry = found.body?.results?.[0]
  if (!entry) throw new Error(`no ${uid} entry for ${JSON.stringify(filters)}: ${found.status} ${JSON.stringify(found.body)}`)
  // The entry's own fields (relations come back as counts in a list: left out).
  const fields = Object.fromEntries(Object.entries(entry).filter(([key, value]) => !ENTRY_META.has(key) && (value === null || typeof value !== 'object')))
  const saved = await call<{ data?: Record<string, unknown> }>('PUT', `${base}/${entry.documentId}`, { token, body: { ...fields, ...changes } })
  if (saved.status !== 200) throw new Error(`${uid} save failed: ${saved.status} ${JSON.stringify(saved.body)}`)
  return saved.body.data!
}

// forms:begin

type AdminForm = { id: number; documentId: string; slug: string; accessToken?: string; submissionCount?: number }

/**
 * A form of the form builder as an editor would make it (admin API, SPEC.md
 * §12): created, or updated when the slug exists, then published. Returns
 * it, with the unlisted link's token.
 */
export async function ensureForm(slug: string, settings: Record<string, unknown> & { definition: unknown }): Promise<AdminForm> {
  const token = await admin()
  const list = await call<{ data: AdminForm[] }>('GET', '/forms/forms', { token })
  const existing = list.body?.data?.find((form) => form.slug === slug)
  const saved = existing
    ? await call<{ data: AdminForm }>('PUT', `/forms/forms/${existing.id}`, { token, body: settings })
    : await call<{ data: AdminForm }>('POST', '/forms/forms', { token, body: { name: slug, slug, ...settings } })
  if (!saved.body?.data) throw new Error(`saving the form ${slug} failed: ${saved.status} ${JSON.stringify(saved.body)}`)
  const published = await call<{ data: AdminForm }>('POST', `/forms/forms/${saved.body.data.id}/publish`, { token })
  if (published.status !== 200) throw new Error(`publishing the form ${slug} failed: ${published.status} ${JSON.stringify(published.body)}`)
  return published.body.data
}

/** Closes a published form, as the editor's "Close" button does. */
export async function closeForm(id: number) {
  const token = await admin()
  const res = await call('PUT', `/forms/forms/${id}`, { token, body: { formStatus: 'closed' } })
  if (res.status !== 200) throw new Error(`closing the form failed: ${res.status} ${JSON.stringify(res.body)}`)
}

/** The newest submissions of a form (admin API), with their answers. */
export async function formSubmissions(id: number): Promise<Array<{ id: string; answers?: Record<string, unknown> }>> {
  const token = await admin()
  const list = await call<{ data: Array<{ id: string }> }>('GET', `/forms/forms/${id}/submissions?sort=createdAt:desc&pageSize=5`, { token })
  return Promise.all(
    (list.body?.data ?? []).map(async (item) => (await call<{ data: { id: string; answers: Record<string, unknown> } }>('GET', `/forms/submissions/${item.id}`, { token })).body.data),
  )
}
// forms:end
