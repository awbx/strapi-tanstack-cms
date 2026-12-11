/**
 * Hand-written zod schemas for the auth routes. Strapi routes use them as
 * `request.body` / `response` (runtime validation in the controllers and the
 * OpenAPI spec `strapi openapi generate` writes); the client imports the same
 * objects for its forms.
 *
 * No transforms: they cannot be expressed in JSON Schema, so normalization
 * (lower-casing emails) happens on the server.
 */
import { isValidPhoneNumber } from 'libphonenumber-js';
import { z } from 'zod';

// ─── Fields ───────────────────────────────────────────────────────────────────

export const emailSchema = z.email().max(254);

/**
 * E.164 (`+212612345678`), checked against the numbering plan with
 * libphonenumber-js. The client's phone input produces E.164; Strapi parses
 * the auth routes' bodies with this schema too.
 */
export const phoneNumberSchema = z
  .string()
  .min(1, 'Enter your phone number')
  .regex(/^\+[1-9]\d{6,14}$/, 'Enter the full number with its country code, e.g. +212612345678')
  .refine((value) => isValidPhoneNumber(value), 'This is not a valid phone number for that country');

/** bcrypt only reads the first 72 bytes, so users-permissions refuses longer passwords. */
export const passwordSchema = z
  .string()
  .min(8)
  .refine((value) => new TextEncoder().encode(value).length <= 72, 'Password must be at most 72 bytes');

export const otpCodeSchema = z.string().regex(/^\d{6}$/, 'The code has 6 digits');

/** Optional device id; sessions are per device (`/auth/sessions`, `/auth/logout`). */
export const deviceIdSchema = z.string().min(1).max(200);

/**
 * A path on the client to land on after sign-in. Relative only (no open
 * redirect): not `//host` nor `/\host`, and no backslash or control
 * character anywhere (browsers drop tabs and newlines from URLs, so
 * `/\t/evil.example` would become `//evil.example`).
 */
export const callbackPathSchema = z
  .string()
  .max(2000)
  .regex(/^\/(?![/\\])/, 'callbackURL must be a path on this site, e.g. /account')
  // eslint-disable-next-line no-control-regex
  .regex(/^[^\\\u0000-\u001f\u007f-\u009f\u2028\u2029]*$/, 'callbackURL must be a path on this site, e.g. /account');

// ─── Email and password (users-permissions `/auth/local*`) ────────────────────

export const signInEmailSchema = z.object({
  email: emailSchema,
  password: z.string().min(1),
});
export type SignInEmail = z.infer<typeof signInEmailSchema>;

/** No `@`: users-permissions signs in by email or username, so a username shaped like an email would shadow that address. */
export const usernameSchema = z
  .string()
  .min(3)
  .max(100)
  .regex(/^[^@]*$/, 'A username cannot contain @');

export const signUpEmailSchema = z.object({
  username: usernameSchema,
  email: emailSchema,
  password: passwordSchema,
});
export type SignUpEmail = z.infer<typeof signUpEmailSchema>;

export const forgotPasswordSchema = z.object({ email: emailSchema });
export type ForgotPassword = z.infer<typeof forgotPasswordSchema>;

export const resetPasswordSchema = z
  .object({
    code: z.string().min(1),
    password: passwordSchema,
    passwordConfirmation: z.string(),
  })
  .refine((v) => v.password === v.passwordConfirmation, {
    path: ['passwordConfirmation'],
    message: 'Passwords do not match',
  });
export type ResetPassword = z.infer<typeof resetPasswordSchema>;

/** users-permissions `/auth/change-password` (signed in); answers with a new session. */
export const changePasswordSchema = z
  .object({
    currentPassword: z.string().min(1),
    password: passwordSchema,
    passwordConfirmation: z.string(),
  })
  .refine((v) => v.password === v.passwordConfirmation, {
    path: ['passwordConfirmation'],
    message: 'Passwords do not match',
  })
  .refine((v) => v.password !== v.currentPassword, {
    path: ['password'],
    message: 'The new password must be different',
  });
export type ChangePassword = z.infer<typeof changePasswordSchema>;

/** users-permissions `/auth/send-email-confirmation`: sends the confirmation email again. */
export const sendEmailConfirmationSchema = z.object({ email: emailSchema });
export type SendEmailConfirmation = z.infer<typeof sendEmailConfirmationSchema>;

// ─── OAuth ────────────────────────────────────────────────────────────────────

/** A users-permissions grant provider name (`google`, `github`, a custom one). */
export const oauthProviderSchema = z
  .string()
  .min(1)
  .max(50)
  .regex(/^[a-z0-9][a-z0-9_-]*$/, 'Unknown provider');

/** Finishes the grant flow: `GET /auth/:provider/callback` with the grant session. */
export const oauthCallbackSchema = z.object({ provider: oauthProviderSchema });
export type OAuthCallback = z.infer<typeof oauthCallbackSchema>;

/** Starts the grant flow (`/connect/:provider`), back to `callbackURL` afterwards. */
export const signInSocialSchema = z.object({
  provider: oauthProviderSchema,
  callbackURL: callbackPathSchema.optional(),
});
export type SignInSocial = z.infer<typeof signInSocialSchema>;

/**
 * OpenID Connect sign-in (auth-extras' own flow: authorization code with
 * PKCE, state and nonce, ID token checked against the provider's keys).
 * Strapi answers the authorize step with the provider's URL and a sealed
 * `transaction` (state, nonce, PKCE verifier, who links) that the client's
 * server keeps in an httpOnly cookie until the provider sends the browser
 * back; the callback step hands both to Strapi.
 */
export const oidcIntentSchema = z.enum(['signIn', 'link']);
export type OidcIntent = z.infer<typeof oidcIntentSchema>;

/** `POST /auth/oidc/:provider/authorize`. `link` needs a signed-in user. */
export const oidcAuthorizeSchema = z.strictObject({
  intent: oidcIntentSchema.default('signIn'),
});
export type OidcAuthorize = z.infer<typeof oidcAuthorizeSchema>;

export const oidcAuthorizeResponseSchema = z.object({
  /** The provider's authorization URL, to send the browser to. */
  url: z.string(),
  /** Sealed by Strapi: opaque to the client, which only stores and returns it. */
  transaction: z.string(),
});
export type OidcAuthorizeResponse = z.infer<typeof oidcAuthorizeResponseSchema>;

/** `POST /auth/oidc/:provider/callback`: the provider's answer and the sealed transaction. */
export const oidcCallbackSchema = z.strictObject({
  code: z.string().min(1).max(4096),
  state: z.string().min(16).max(200),
  transaction: z.string().min(16).max(8192),
  deviceId: deviceIdSchema.optional(),
});
export type OidcCallback = z.infer<typeof oidcCallbackSchema>;

// ─── Magic link ───────────────────────────────────────────────────────────────

/**
 * What a magic link is for: `signIn` (default), or `link`: adding the address
 * to the signed-in account that asked for it (the token is bound to that
 * user; `/auth/magic-link/link` takes only such tokens, `/verify` never).
 */
export const magicLinkPurposeSchema = z.enum(['signIn', 'link']);
export type MagicLinkPurpose = z.infer<typeof magicLinkPurposeSchema>;

/*
 * Auth request bodies are strict: unknown fields are a 400 (a padded body
 * would otherwise get its own users-permissions rate-limit key).
 */
export const magicLinkSendSchema = z.strictObject({
  email: emailSchema,
  /** Where the client sends the user after verifying; passed through the link. */
  callbackURL: callbackPathSchema.optional(),
  purpose: magicLinkPurposeSchema.optional(),
});
export type MagicLinkSend = z.infer<typeof magicLinkSendSchema>;

export const magicLinkVerifySchema = z.strictObject({
  token: z.string().min(16).max(200),
  deviceId: deviceIdSchema.optional(),
});
export type MagicLinkVerify = z.infer<typeof magicLinkVerifySchema>;

/** Adds the email of a magic link to the signed-in user (authenticated). */
export const magicLinkLinkSchema = z.strictObject({
  token: z.string().min(16).max(200),
});
export type MagicLinkLink = z.infer<typeof magicLinkLinkSchema>;

// ─── Phone OTP ────────────────────────────────────────────────────────────────

export const phoneSendOtpSchema = z.strictObject({
  phoneNumber: phoneNumberSchema,
});
export type PhoneSendOtp = z.infer<typeof phoneSendOtpSchema>;

export const phoneVerifySchema = z.strictObject({
  phoneNumber: phoneNumberSchema,
  code: otpCodeSchema,
  deviceId: deviceIdSchema.optional(),
});
export type PhoneVerify = z.infer<typeof phoneVerifySchema>;

/** Adds a verified phone number to the signed-in user (authenticated). */
export const phoneLinkSchema = z.strictObject({
  phoneNumber: phoneNumberSchema,
  code: otpCodeSchema,
});
export type PhoneLink = z.infer<typeof phoneLinkSchema>;

// ─── Profile (`PUT /auth/profile`, the complete-your-profile flow) ────────────

/**
 * The user's profile: the fields `PUT /auth/profile` (auth-extras) takes, the
 * steps of the client's "complete your profile" flow, and what must hold for
 * the profile to count as complete. Strapi's user schema extension reads the
 * option lists from here too, so the three never disagree.
 *
 * Forms hold `''` for an empty optional text or select; the server stores it
 * as null (no transforms here, see the top of this file).
 */

/** The site's locales (Strapi i18n): the language the user reads Acme in. */
export const PROFILE_LANGUAGES = ['en', 'fr', 'uk'] as const;
export type ProfileLanguage = (typeof PROFILE_LANGUAGES)[number];

/** Team sizes. Identifiers, not ranges: Strapi enumerations become GraphQL enums. */
export const TEAM_SIZES = ['solo', 'small', 'medium', 'large', 'enterprise'] as const;
export type TeamSize = (typeof TEAM_SIZES)[number];

/** Interests: the slugs of the article and event categories. */
export const PROFILE_INTERESTS = ['technology', 'business', 'community'] as const;
export type ProfileInterest = (typeof PROFILE_INTERESTS)[number];

const personName = (label: string) =>
  z
    .string(`Enter your ${label.toLowerCase()}`)
    .max(60, `${label} is at most 60 characters`)
    .regex(/\S/, `Enter your ${label.toLowerCase()}`);

/** Same bounds as sign-up (no `@` either); uniqueness is checked by the server. */
export const profileUsernameSchema = z
  .string('Choose a username')
  .min(3, 'At least 3 characters')
  .max(100, 'At most 100 characters')
  .regex(/^\S(.*\S)?$/, 'No spaces at the start or end')
  .regex(/^[^@]*$/, 'A username cannot contain @');

const optionalText = (max: number) => z.string().max(max, `At most ${max} characters`);

/** Step 1, required: who you are. */
export const profileAboutSchema = z.object({
  firstName: personName('First name'),
  lastName: personName('Last name'),
  username: profileUsernameSchema,
});
export type ProfileAbout = z.infer<typeof profileAboutSchema>;

/** Step 2, optional: where you work. */
export const profileWorkSchema = z.object({
  jobTitle: optionalText(100),
  company: optionalText(100),
  teamSize: z.union([z.enum(TEAM_SIZES), z.literal('')]),
});
export type ProfileWork = z.infer<typeof profileWorkSchema>;

/** Step 3: language (required), newsletter and interests. */
export const profilePreferencesSchema = z.object({
  language: z.enum(PROFILE_LANGUAGES, 'Choose a language'),
  newsletter: z.boolean(),
  interests: z.array(z.enum(PROFILE_INTERESTS)).max(PROFILE_INTERESTS.length),
});
export type ProfilePreferences = z.infer<typeof profilePreferencesSchema>;

/** Every step's fields, as the forms hold them. */
export const profileFormSchema = profileAboutSchema.extend(profileWorkSchema.shape).extend(profilePreferencesSchema.shape);
export type ProfileForm = z.infer<typeof profileFormSchema>;

/** What a complete profile has: the required fields of every step. */
export const profileCompleteSchema = profileAboutSchema.extend({ language: profilePreferencesSchema.shape.language });

/**
 * `PUT /auth/profile` (signed in): any subset of the profile fields, nothing
 * else (strict: role, email, confirmed, blocked, provider… are refused, not
 * ignored). `complete: true` asks the server to mark the profile complete;
 * it does only when the stored profile, with this update, passes
 * `profileCompleteSchema`.
 */
export const profileUpdateSchema = z.strictObject({
  firstName: profileAboutSchema.shape.firstName.optional(),
  lastName: profileAboutSchema.shape.lastName.optional(),
  username: profileUsernameSchema.optional(),
  jobTitle: profileWorkSchema.shape.jobTitle.nullable().optional(),
  company: profileWorkSchema.shape.company.nullable().optional(),
  teamSize: profileWorkSchema.shape.teamSize.nullable().optional(),
  language: profilePreferencesSchema.shape.language.optional(),
  newsletter: z.boolean().optional(),
  interests: profilePreferencesSchema.shape.interests.optional(),
  complete: z.boolean().optional(),
});
export type ProfileUpdate = z.infer<typeof profileUpdateSchema>;

/**
 * The profile as the session carries it (`GET /auth/me`, `PUT /auth/profile`).
 * Private on the user model, so `/users/me` and relations never show them.
 */
export const profileFieldsSchema = z.object({
  firstName: z.string().nullable().optional(),
  lastName: z.string().nullable().optional(),
  jobTitle: z.string().nullable().optional(),
  company: z.string().nullable().optional(),
  teamSize: z.enum(TEAM_SIZES).nullable().optional(),
  language: z.enum(PROFILE_LANGUAGES).nullable().optional(),
  newsletter: z.boolean().nullable().optional(),
  interests: z.array(z.string()).nullable().optional(),
  /** Set by the server when the last step is submitted with every required field. */
  profileCompletedAt: z.string().nullable().optional(),
});
export type ProfileFields = z.infer<typeof profileFieldsSchema>;

/** The profile attributes of the user, as stored (`profileCompletedAt` is server-set). */
export const PROFILE_FIELDS = Object.keys(profileFieldsSchema.shape) as Array<keyof ProfileFields>;

// ─── Responses ────────────────────────────────────────────────────────────────

export const authRoleSchema = z.object({
  id: z.number(),
  documentId: z.string(),
  name: z.string(),
  description: z.string().nullable(),
  type: z.string(),
  createdAt: z.string(),
  updatedAt: z.string(),
  publishedAt: z.string().nullable().optional(),
});

/** The users-permissions user, as the content API sanitizes it. */
export const authUserSchema = z.object({
  id: z.number(),
  documentId: z.string(),
  username: z.string(),
  email: z.string(),
  provider: z.string(),
  confirmed: z.boolean(),
  blocked: z.boolean(),
  phoneNumber: z.string().nullable().optional(),
  role: z.union([z.number(), authRoleSchema]).optional(),
  createdAt: z.string(),
  updatedAt: z.string(),
  publishedAt: z.string().nullable().optional(),
});
export type AuthUser = z.infer<typeof authUserSchema>;
export type AuthRole = z.infer<typeof authRoleSchema>;

/** Every sign-in (password, magic link, phone, OAuth) returns a session. */
export const authResponseSchema = z.object({
  jwt: z.string(),
  refreshToken: z.string(),
  user: authUserSchema,
});
export type AuthResponse = z.infer<typeof authResponseSchema>;

export const authUserResponseSchema = z.object({ user: authUserSchema });
export type AuthUserResponse = z.infer<typeof authUserResponseSchema>;

/** The role as the session carries it: what `can()` and the UI need, nothing more. */
export const sessionRoleSchema = z.object({
  type: z.string(),
  name: z.string(),
});
export type SessionRole = z.infer<typeof sessionRoleSchema>;

/** The signed-in user with its role (`GET /auth/me`), without granting `role.find`. */
export const sessionUserSchema = authUserSchema
  .omit({ role: true })
  .extend(profileFieldsSchema.shape)
  .extend({ role: sessionRoleSchema.nullable() });
export type SessionUserData = z.infer<typeof sessionUserSchema>;

/** `GET /auth/me` (signed in): the session's user. */
export const authMeResponseSchema = z.object({ user: sessionUserSchema });
export type AuthMeResponse = z.infer<typeof authMeResponseSchema>;

export const identityProviderSchema = z.string();

export const authIdentitySchema = z.object({
  documentId: z.string(),
  provider: identityProviderSchema,
  email: z.string().nullable().optional(),
  phone: z.string().nullable().optional(),
  verifiedAt: z.string().nullable().optional(),
  createdAt: z.string(),
});
export type AuthIdentity = z.infer<typeof authIdentitySchema>;

export const authIdentitiesResponseSchema = z.object({ data: z.array(authIdentitySchema) });
export type AuthIdentitiesResponse = z.infer<typeof authIdentitiesResponseSchema>;

/**
 * `POST /auth/oidc/:provider/callback`: a session (`signIn`), or the provider
 * linked to the signed-in user (`link`, no new tokens).
 */
export const oidcCallbackResponseSchema = z.object({
  intent: oidcIntentSchema,
  jwt: z.string().optional(),
  refreshToken: z.string().optional(),
  user: authUserSchema,
  /** A new account was created by this sign-in (the client goes on to complete the profile). */
  created: z.boolean(),
});
export type OidcCallbackResponse = z.infer<typeof oidcCallbackResponseSchema>;

/** One entry of users-permissions `GET /auth/sessions` (`{ data: [...] }`). */
export const authSessionEntrySchema = z.object({
  id: z.string(),
  deviceId: z.string().optional(),
  deviceName: z.string().optional(),
  /** The session of the request that listed them. */
  current: z.boolean(),
  loginAt: z.string().optional(),
  lastActiveAt: z.string().optional(),
});
export type AuthSessionEntry = z.infer<typeof authSessionEntrySchema>;

export const authSessionsResponseSchema = z.object({ data: z.array(authSessionEntrySchema) });
export type AuthSessionsResponse = z.infer<typeof authSessionsResponseSchema>;

// ─── Your data (GDPR: export and erasure) ─────────────────────────────────────

/**
 * `GET /auth/me/export` (signed in): everything the site holds about the
 * user, one entry per source (`account`, `newsletter`, `contactMessages`,
 * ...). The sources' shapes are documented in the README ("Personal data");
 * secrets (password hash, tokens, IP hashes) are never in it.
 */
export const accountExportSchema = z.object({
  format: z.literal('cms-personal-data/1'),
  exportedAt: z.string(),
  /** The addresses and numbers the data was looked up by. */
  subject: z.object({ emails: z.array(z.string()), phones: z.array(z.string()) }),
  data: z.record(z.string(), z.unknown()),
});
export type AccountExport = z.infer<typeof accountExportSchema>;

/**
 * `GET /auth/me/reauth` (signed in): what `DELETE /auth/me` will ask for. An
 * account with a password confirms with it; one without needs a sign-in
 * (magic link, code, provider) less than `maxAgeSeconds` old.
 */
export const accountReauthSchema = z.object({
  method: z.enum(['password', 'recentSignIn']),
  /** The current session started within `maxAgeSeconds` (only `recentSignIn` reads it). */
  recentSignIn: z.boolean(),
  maxAgeSeconds: z.number(),
});
export type AccountReauth = z.infer<typeof accountReauthSchema>;

/**
 * `POST /auth/me/reauth` (accounts with a password): the password again
 * marks the session as confirmed, for `DELETE /auth/me`.
 */
export const accountReauthRequestSchema = z.strictObject({
  password: z.string().min(1, 'Enter your password').max(200),
});
export type AccountReauthRequest = z.infer<typeof accountReauthRequestSchema>;

/** `details.code` of auth-extras errors, for the client to branch on. */
export const AUTH_ERROR_CODES = {
  /** An account with this email exists; sign in to it, then link the provider. */
  accountExists: 'ACCOUNT_EXISTS',
  invalidToken: 'INVALID_TOKEN',
  invalidCode: 'INVALID_CODE',
  tooManyAttempts: 'TOO_MANY_ATTEMPTS',
  rateLimited: 'RATE_LIMITED',
  signUpDisabled: 'SIGN_UP_DISABLED',
  alreadyLinked: 'ALREADY_LINKED',
  blocked: 'BLOCKED',
  /** Deleting the account needs the password, or a sign-in within the last few minutes. */
  reauthRequired: 'REAUTH_REQUIRED',
  invalidPassword: 'INVALID_PASSWORD',
  /** The provider did not assert that the email is verified: no new account, no linking by email. */
  emailNotVerified: 'EMAIL_NOT_VERIFIED',
  /** Removing this sign-in method would leave the account with none. */
  lastSignInMethod: 'LAST_SIGN_IN_METHOD',
  /** The provider round trip failed (state, nonce, token exchange or ID token checks). */
  oauthFailed: 'OAUTH_FAILED',
} as const;
export type AuthErrorCode = (typeof AUTH_ERROR_CODES)[keyof typeof AUTH_ERROR_CODES];
