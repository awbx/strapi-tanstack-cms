import { AUTH_FEATURES } from '@cms/shared'
import { notFound } from '@tanstack/react-router'

/*
 * UI gating of auth: a disabled feature's routes are not found and its
 * controls are not rendered (Strapi does not register its routes either).
 */

export const SIGN_IN_METHODS = ['password', 'magic-link', 'phone'] as const
export type SignInMethod = (typeof SIGN_IN_METHODS)[number]

const METHOD_ENABLED: Record<SignInMethod, boolean> = {
  password: AUTH_FEATURES.password,
  'magic-link': AUTH_FEATURES.magicLink,
  phone: AUTH_FEATURES.phoneOtp,
}

/** The sign-in tabs to show, in order. */
export function enabledSignInMethods(features: Record<SignInMethod, boolean> = METHOD_ENABLED): SignInMethod[] {
  return SIGN_IN_METHODS.filter((method) => features[method])
}

/** For `beforeLoad`: the route does not exist unless `enabled`. */
export function requireFeature(enabled: boolean) {
  if (!enabled) throw notFound()
}

/**
 * The `callbackURL` of a magic link that adds an email to the signed-in
 * account (the landing page links instead of signing in).
 */
export const LINK_EMAIL_CALLBACK = '/account?link=email'

/** Where to land after signing in when nothing asked for a page. */
export const DEFAULT_SIGNED_IN_PATH = '/account'
