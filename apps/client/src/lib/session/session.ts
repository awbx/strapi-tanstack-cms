import { createIsomorphicFn, createServerFn } from '@tanstack/react-start'

/*
 * The signed-in site user (Strapi users-permissions), for routes and
 * components. The server-only side lives in session.server.ts and is imported
 * inside server code only, so it never reaches the browser bundle.
 */

/** The user of auth-extras' `GET /api/auth/me` (`{ user }`): role with its type and name only. */
export interface SessionUser {
  id: number
  documentId: string
  username: string
  email: string
  provider?: string
  confirmed?: boolean
  blocked?: boolean
  phoneNumber?: string | null
  role: { type: string; name: string } | null
  createdAt?: string
  updatedAt?: string
}

function asUser(value: unknown): SessionUser | null {
  if (typeof value !== 'object' || value === null) return null
  const user = (value as { user?: Partial<SessionUser> }).user
  if (!user || typeof user.id !== 'number' || typeof user.email !== 'string') return null
  return { ...user, role: user.role ?? null } as SessionUser
}

/**
 * The current user, or null. On the server it reads the request's cookies and
 * asks Strapi (refreshing the session if needed); in the browser it goes
 * through the BFF proxy. For `beforeLoad` guards and loaders.
 */
export const getUserSession = createIsomorphicFn()
  .server(async (): Promise<SessionUser | null> => {
    const { fetchStrapiAsUser, hasSessionCookies } = await import('./session.server')
    if (!hasSessionCookies()) return null
    const response = await fetchStrapiAsUser('/api/auth/me', { headers: { accept: 'application/json' } })
    if (!response.ok) {
      await response.body?.cancel()
      return null
    }
    return asUser(await response.json())
  })
  .client(async (): Promise<SessionUser | null> => {
    const response = await fetch('/api/strapi/auth/me', {
      credentials: 'same-origin',
      headers: { accept: 'application/json' },
    })
    if (!response.ok) return null
    return asUser(await response.json())
  })

/** Ends the session in Strapi (revokes the refresh token) and clears the cookies. */
export const signOut = createServerFn({ method: 'POST' }).handler(async () => {
  const { clearSession, fetchStrapiAsUser, hasSessionCookies } = await import('./session.server')
  if (hasSessionCookies()) {
    try {
      const response = await fetchStrapiAsUser('/api/auth/logout', {
        method: 'POST',
        headers: { 'content-type': 'application/json', accept: 'application/json' },
        body: '{}',
      })
      await response.body?.cancel()
    } catch {
      // Strapi unreachable: the cookies are cleared anyway; the refresh token expires on its own.
    }
  }
  clearSession()
  return { ok: true as const }
})
