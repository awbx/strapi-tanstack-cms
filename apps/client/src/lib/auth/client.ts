import { createStrapiAuthClient, magicLinkClient, phoneNumberClient, type ServerActionsOf } from '@cms/strapi-client/auth'

import { fetchClient } from '@/lib/api'

import {
  changePasswordFn,
  magicLinkVerifyFn,
  phoneVerifyFn,
  resetPasswordFn,
  signInEmailFn,
  signOutFn,
  signUpEmailFn,
  socialCallbackFn,
} from './server-fns'

/*
 * The app's auth client. Every plugin is registered with every option on, so
 * its type is complete; what is enabled is decided by `AUTH_FEATURES` (server
 * routes and UI). Token-issuing calls are server functions; the rest goes
 * through `fetchClient` (the BFF proxy in the browser).
 */
const plugins = [magicLinkClient(), phoneNumberClient()] as const

const actions: ServerActionsOf<typeof plugins> = {
  signInEmail: (data) => signInEmailFn({ data }),
  signUpEmail: (data) => signUpEmailFn({ data }),
  resetPassword: (data) => resetPasswordFn({ data }),
  changePassword: (data) => changePasswordFn({ data }),
  socialCallback: (data) => socialCallbackFn({ data }),
  signOut: () => signOutFn(),
  magicLinkVerify: (data) => magicLinkVerifyFn({ data }),
  phoneVerify: (data) => phoneVerifyFn({ data }),
}

/** Where the browser starts an OAuth sign-in (server route, see routes/auth/social.$provider.ts). */
export function socialSignInURL({ provider, callbackURL }: { provider: string; callbackURL?: string }) {
  const search = callbackURL ? `?${new URLSearchParams({ nextUrl: callbackURL })}` : ''
  return `/auth/social/${encodeURIComponent(provider)}${search}`
}

export const authClient = createStrapiAuthClient({
  plugins,
  transport: { fetchClient, actions, socialSignInURL },
})

export type AuthClient = typeof authClient
