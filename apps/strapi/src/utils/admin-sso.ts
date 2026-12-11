/**
 * Admin panel SSO (oidc-sso plugin): who a provider's ID token signs in as.
 * The plugin matches admins by email, so the email is the key to every admin
 * account, the super admin's included. It is taken only when the provider
 * vouches for it:
 *
 * - `email_verified: true` (Google, Keycloak, Authentik, Okta, ...);
 * - Microsoft Entra ID: `xms_edov: true` ("email domain owner verified": the
 *   address is in a verified domain of the user's tenant). Entra's `email`
 *   is whatever the account's mail attribute says, which a tenant admin can
 *   set to any address. Add the optional claims `email` and `xms_edov` to the
 *   app registration (Token configuration, ID token).
 *
 * `preferred_username` is never the email: it is a display hint the user or
 * the tenant can set (Entra: the UPN, any string in the tenant's domains).
 * Anything else throws, which refuses the sign-in.
 */
type Claims = Record<string, unknown>;

const isTrue = (value: unknown) => value === true || value === 'true';
const text = (value: unknown) => (typeof value === 'string' ? value.trim() : '');

export function adminSsoUserMapping(claims: Claims) {
  const email = text(claims.email).toLowerCase();
  if (!email) throw new Error('[oidc-sso] the ID token has no email claim (preferred_username is not used)');
  const verified = 'xms_edov' in claims || typeof claims.tid === 'string' ? isTrue(claims.xms_edov) : isTrue(claims.email_verified);
  if (!verified) throw new Error('[oidc-sso] the provider does not say the email is verified (email_verified / xms_edov)');

  const fullName = text(claims.name);
  const parts = fullName ? fullName.split(/\s+/) : [];
  return {
    email,
    firstName: text(claims.given_name) || parts[0] || '',
    lastName: text(claims.family_name) || parts.slice(1).join(' '),
  };
}
