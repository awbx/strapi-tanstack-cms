export {
  createStrapiAuthClient,
  SESSION_QUERY_KEY,
  toSessionUser,
  type AuthClientContext,
  type CoreAuthClient,
  type InputSchema,
  type RoleLike,
  type ServerActionsOf,
  type StrapiAuthClient,
  type StrapiAuthClientOptions,
  type StrapiAuthClientPlugin,
} from "./client";
export {
  magicLinkClient,
  phoneNumberClient,
  type MagicLinkClientExtension,
  type MagicLinkServerActions,
  type PhoneNumberClientExtension,
  type PhoneNumberServerActions,
} from "./plugins";
export { authErrorCode, fail, ok, strapiAuthError, toAuthError, validationError } from "./errors";
export type * from "./types";
