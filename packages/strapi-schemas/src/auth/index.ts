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

/** E.164 (`+212612345678`), checked against the numbering plan with libphonenumber-js. */
export const phoneNumberSchema = z
  .string()
  .regex(/^\+[1-9]\d{6,14}$/, 'Phone number must be in E.164 format, e.g. +212612345678')
  .refine((value) => isValidPhoneNumber(value), 'Invalid phone number');

/** bcrypt only reads the first 72 bytes, so users-permissions refuses longer passwords. */
export const passwordSchema = z
  .string()
  .min(8)
  .refine((value) => new TextEncoder().encode(value).length <= 72, 'Password must be at most 72 bytes');

export const otpCodeSchema = z.string().regex(/^\d{6}$/, 'The code has 6 digits');

/** Optional device id; sessions are per device (`/auth/sessions`, `/auth/logout`). */
export const deviceIdSchema = z.string().min(1).max(200);

/** A path on the client to land on after sign-in. Relative only (no open redirect). */
export const callbackPathSchema = z
  .string()
  .max(2000)
  .regex(/^\/(?![/\\])/, 'callbackURL must be a path on this site, e.g. /account');

// ─── Email and password (users-permissions `/auth/local*`) ────────────────────

export const signInEmailSchema = z.object({
  email: emailSchema,
  password: z.string().min(1),
});
export type SignInEmail = z.infer<typeof signInEmailSchema>;

export const signUpEmailSchema = z.object({
  username: z.string().min(3).max(100),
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

// ─── Magic link ───────────────────────────────────────────────────────────────

export const magicLinkSendSchema = z.object({
  email: emailSchema,
  /** Where the client sends the user after verifying; passed through the link. */
  callbackURL: callbackPathSchema.optional(),
});
export type MagicLinkSend = z.infer<typeof magicLinkSendSchema>;

export const magicLinkVerifySchema = z.object({
  token: z.string().min(16).max(200),
  deviceId: deviceIdSchema.optional(),
});
export type MagicLinkVerify = z.infer<typeof magicLinkVerifySchema>;

/** Adds the email of a magic link to the signed-in user (authenticated). */
export const magicLinkLinkSchema = z.object({
  token: z.string().min(16).max(200),
});
export type MagicLinkLink = z.infer<typeof magicLinkLinkSchema>;

// ─── Phone OTP ────────────────────────────────────────────────────────────────

export const phoneSendOtpSchema = z.object({
  phoneNumber: phoneNumberSchema,
});
export type PhoneSendOtp = z.infer<typeof phoneSendOtpSchema>;

export const phoneVerifySchema = z.object({
  phoneNumber: phoneNumberSchema,
  code: otpCodeSchema,
  deviceId: deviceIdSchema.optional(),
});
export type PhoneVerify = z.infer<typeof phoneVerifySchema>;

/** Adds a verified phone number to the signed-in user (authenticated). */
export const phoneLinkSchema = z.object({
  phoneNumber: phoneNumberSchema,
  code: otpCodeSchema,
});
export type PhoneLink = z.infer<typeof phoneLinkSchema>;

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
export const sessionUserSchema = authUserSchema.omit({ role: true }).extend({
  role: sessionRoleSchema.nullable(),
});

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
} as const;
export type AuthErrorCode = (typeof AUTH_ERROR_CODES)[keyof typeof AUTH_ERROR_CODES];
