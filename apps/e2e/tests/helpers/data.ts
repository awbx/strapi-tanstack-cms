let seq = 0

/** Unique per run and per call, so tests never collide in a reused database. */
export const unique = (prefix: string) =>
  `${prefix}${Date.now().toString(36)}${(seq += 1)}${Math.random().toString(36).slice(2, 6)}`

export const uniqueEmail = (prefix = 'e2e') => `${unique(prefix)}@example.com`

/** A valid Moroccan mobile number (E.164), different each call. */
export const uniquePhone = () => `+2126${String(10_000_000 + Math.floor(Math.random() * 89_999_999)).slice(0, 8)}`

export const PASSWORD = 'E2e-password-1'
