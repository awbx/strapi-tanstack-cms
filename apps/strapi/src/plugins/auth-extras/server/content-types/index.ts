// Internal content types: hidden from the content manager and the
// content-type builder. Plain objects (not schema.json) so tsc compiles them
// with the rest of the plugin.

const hidden = {
  'content-manager': { visible: false },
  'content-type-builder': { visible: false },
};

/**
 * One pending proof of ownership: a magic link token or a phone OTP. Only a
 * keyed hash of the secret is stored. Rows are single-use (`consumedAt`) and
 * also serve as the rate-limit log for the send endpoints.
 *
 * `oauth_state`: an OpenID Connect sign-in under way (the hash of its
 * `state`, identifier `oidc:<provider>`, no personal data), so a provider's
 * answer is accepted once only; also the per-IP limit on starting sign-ins.
 */
const authVerification = {
  schema: {
    kind: 'collectionType',
    collectionName: 'auth_verifications',
    info: {
      singularName: 'auth-verification',
      pluralName: 'auth-verifications',
      displayName: 'Auth verification',
    },
    options: { draftAndPublish: false },
    pluginOptions: hidden,
    attributes: {
      type: { type: 'enumeration', enum: ['magic_link', 'phone_otp', 'oauth_state'], required: true },
      /** Lower-cased email (magic link) or E.164 phone number (OTP). */
      identifier: { type: 'string', required: true },
      tokenHash: { type: 'string', required: true, private: true },
      expiresAt: { type: 'datetime', required: true },
      attempts: { type: 'integer', default: 0 },
      consumedAt: { type: 'datetime' },
      /** Keyed hash (HMAC) of the requester IP, for the per-IP send limit; never the IP. */
      ip: { type: 'string', private: true },
      /** Extra data carried through the link (callbackURL). Not `meta`: reserved in Strapi 5. */
      linkData: { type: 'json', private: true },
    },
  },
};

/**
 * One way to sign in to a user: one user, many identities. `user.provider`
 * of users-permissions only says how the account was created.
 */
const authIdentity = {
  schema: {
    kind: 'collectionType',
    collectionName: 'auth_identities',
    info: {
      singularName: 'auth-identity',
      pluralName: 'auth-identities',
      displayName: 'Auth identity',
    },
    options: { draftAndPublish: false },
    pluginOptions: hidden,
    attributes: {
      user: { type: 'relation', relation: 'manyToOne', target: 'plugin::users-permissions.user' },
      /** `local`, `magic_link`, `phone` or an OAuth provider (`microsoft`, `google`, `oidc`, `github`, ...). */
      provider: { type: 'string', required: true },
      /** The provider's id for the user (email for magic links, the number for phone, `tid:oid` for Microsoft, `sub` for other OpenID Connect providers). */
      providerUserId: { type: 'string', required: true },
      email: { type: 'email' },
      phone: { type: 'string' },
      verifiedAt: { type: 'datetime' },
    },
  },
};

export default {
  'auth-verification': authVerification,
  'auth-identity': authIdentity,
};
