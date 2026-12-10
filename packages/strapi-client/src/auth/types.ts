import type {
  AuthErrorCode,
  AuthIdentity,
  SessionRole,
  AuthSessionEntry,
  AuthUser,
  ChangePassword,
  OAuthCallback,
  ProfileFields,
  ResetPassword,
  SignInEmail,
  SignUpEmail,
} from "@cms/strapi-schemas/auth";

import type { StrapiError } from "../error";
import type { StrapiFetchClient } from "../api";

/**
 * A Strapi error from an auth call. auth-extras puts its machine-readable code
 * in `error.details.code` (`AUTH_ERROR_CODES`); users-permissions errors have
 * none and are told apart by `error.message`.
 */
export interface StrapiAuthError extends StrapiError {
  error: StrapiError["error"] & {
    details: StrapiError["error"]["details"] & { code?: AuthErrorCode };
  };
}

/** better-auth style result: never throws for an expected failure. */
export type AuthResult<T> = { data: T; error: null } | { data: null; error: StrapiAuthError };

/**
 * The signed-in user (`GET /auth/me`): users-permissions user with its role's
 * type and name (or null), and the user's own profile (`profileCompletedAt`
 * null until the profile is complete).
 */
export type SessionUser = Omit<AuthUser, "role"> & ProfileFields & { role: SessionRole | null };

/** What `useSession()` / `getSession()` hold. */
export interface Session {
  user: SessionUser;
}

/** A sign-in that started a session. The tokens stay in the server's cookies. */
export interface SignedIn {
  user: SessionUser;
}

export interface SignedUp {
  user: SessionUser;
  /** False when the email must be confirmed first (no session yet). */
  session: boolean;
}

export interface SocialSignedIn extends SignedIn {
  /** Where to go next, as passed to `signIn.social({ callbackURL })`. Always a local path. */
  callbackURL?: string;
}

/** What a server action answers: the user as Strapi returned it (role as an id at most). */
export interface ServerSignedIn {
  user: AuthUser;
}
export interface ServerSignedUp extends ServerSignedIn {
  session: boolean;
}
export interface ServerSocialSignedIn extends ServerSignedIn {
  callbackURL?: string;
}

/**
 * Calls that issue (or end) a session. They must run on the server: Strapi's
 * tokens go into httpOnly cookies there and never reach the browser. The app
 * implements them as server functions.
 */
export interface CoreServerActions {
  signInEmail(input: SignInEmail): Promise<AuthResult<ServerSignedIn>>;
  signUpEmail(input: SignUpEmail): Promise<AuthResult<ServerSignedUp>>;
  resetPassword(input: ResetPassword): Promise<AuthResult<ServerSignedIn>>;
  changePassword(input: ChangePassword): Promise<AuthResult<ServerSignedIn>>;
  /** Finishes the OAuth grant flow (`GET /auth/:provider/callback`); links when signed in. */
  socialCallback(input: OAuthCallback): Promise<AuthResult<ServerSocialSignedIn>>;
  signOut(): Promise<AuthResult<{ ok: true }>>;
}

/**
 * How the auth client reaches Strapi. The package only shapes the API; the
 * app decides the transport.
 */
export interface StrapiAuthTransport<Actions> {
  /** Everything that does not issue tokens: through the BFF proxy in the browser. */
  fetchClient: StrapiFetchClient;
  /** Token-issuing calls (server functions). */
  actions: Actions;
  /** Where the browser starts the OAuth grant flow for `provider`. */
  socialSignInURL(input: { provider: string; callbackURL?: string }): string;
  /** Full-page navigation (OAuth). Defaults to `location.assign`. */
  navigate?(url: string): void;
}

export type { AuthErrorCode, AuthIdentity, AuthSessionEntry, ProfileFields };
