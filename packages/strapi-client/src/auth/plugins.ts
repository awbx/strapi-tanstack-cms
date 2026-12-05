/**
 * Client plugins for the auth-extras methods. Registered with every option on
 * (the client's types stay complete); `AUTH_FEATURES` gates them in the UI and
 * Strapi does not register the routes of a disabled method.
 */
import {
  magicLinkLinkSchema,
  magicLinkSendSchema,
  magicLinkVerifySchema,
  phoneLinkSchema,
  phoneSendOtpSchema,
  phoneVerifySchema,
  type MagicLinkLink,
  type MagicLinkSend,
  type MagicLinkVerify,
  type PhoneLink,
  type PhoneSendOtp,
  type PhoneVerify,
} from "@cms/strapi-schemas/auth";

import { toSessionUser, type AuthClientContext, type StrapiAuthClientPlugin } from "./client";
import { ok } from "./errors";
import type { AuthResult, ServerSignedIn, SessionUser, SignedIn } from "./types";

/** Server actions of the magic-link plugin (the verify call issues a session). */
export interface MagicLinkServerActions {
  magicLinkVerify(input: MagicLinkVerify): Promise<AuthResult<ServerSignedIn>>;
}

export interface MagicLinkClientExtension {
  signIn: {
    /** Emails a one-time sign-in link (`POST /auth/magic-link/send`, always 204). */
    magicLink(input: MagicLinkSend): Promise<AuthResult<{ ok: true }>>;
  };
  magicLink: {
    /** On the link's landing page: signs in with its token. */
    verify(input: MagicLinkVerify): Promise<AuthResult<SignedIn>>;
    /** Signed in: adds the link's email to the account. */
    link(input: MagicLinkLink): Promise<AuthResult<{ user: SessionUser }>>;
  };
}

/** Server actions of the phone-number plugin. */
export interface PhoneNumberServerActions {
  phoneVerify(input: PhoneVerify): Promise<AuthResult<ServerSignedIn>>;
}

export interface PhoneNumberClientExtension {
  phoneNumber: {
    /** Texts a 6-digit code (`POST /auth/phone/send-otp`, always 204). */
    sendOtp(input: PhoneSendOtp): Promise<AuthResult<{ ok: true }>>;
    /** Signs in (or up) with the code. */
    verify(input: PhoneVerify): Promise<AuthResult<SignedIn>>;
    /** Signed in: adds the verified number to the account. */
    link(input: PhoneLink): Promise<AuthResult<{ user: SessionUser }>>;
  };
}

function afterSignIn(context: AuthClientContext<unknown>, result: AuthResult<ServerSignedIn>): AuthResult<SignedIn> {
  if (!result.data) return result as AuthResult<never>;
  const user = toSessionUser(result.data.user);
  context.sessionChanged({ user });
  context.sessionChanged(undefined);
  return ok({ ...result.data, user });
}

function afterLink(context: AuthClientContext<unknown>, result: AuthResult<{ user: unknown }>) {
  if (!result.data) return result as AuthResult<never>;
  // The account changed (email or phone): refetch the session.
  context.sessionChanged(undefined);
  return ok({ user: toSessionUser(result.data.user) });
}

export function magicLinkClient(): StrapiAuthClientPlugin<"magicLink", MagicLinkServerActions, MagicLinkClientExtension> {
  return {
    id: "magicLink",
    extend(context) {
      const { run, fromFetch, fetchClient, actions } = context;
      const untyped = context as AuthClientContext<unknown>;
      return {
        signIn: {
          magicLink: (input) =>
            run(magicLinkSendSchema, input, (body) =>
              fromFetch(fetchClient.POST("/auth/magic-link/send", { body }), () => ({ ok: true as const })),
            ),
        },
        magicLink: {
          verify: (input) =>
            run(magicLinkVerifySchema, input, async (parsed) => afterSignIn(untyped, await actions.magicLinkVerify(parsed))),
          link: (input) =>
            run(magicLinkLinkSchema, input, async (body) =>
              afterLink(untyped, await fromFetch(fetchClient.POST("/auth/magic-link/link", { body }))),
            ),
        },
      };
    },
  };
}

export function phoneNumberClient(): StrapiAuthClientPlugin<"phoneNumber", PhoneNumberServerActions, PhoneNumberClientExtension> {
  return {
    id: "phoneNumber",
    extend(context) {
      const { run, fromFetch, fetchClient, actions } = context;
      const untyped = context as AuthClientContext<unknown>;
      return {
        phoneNumber: {
          sendOtp: (input) =>
            run(phoneSendOtpSchema, input, (body) =>
              fromFetch(fetchClient.POST("/auth/phone/send-otp", { body }), () => ({ ok: true as const })),
            ),
          verify: (input) =>
            run(phoneVerifySchema, input, async (parsed) => afterSignIn(untyped, await actions.phoneVerify(parsed))),
          link: (input) =>
            run(phoneLinkSchema, input, async (body) =>
              afterLink(untyped, await fromFetch(fetchClient.POST("/auth/phone/link", { body }))),
            ),
        },
      };
    },
  };
}
