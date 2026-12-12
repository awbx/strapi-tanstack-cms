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
 * One exception: when the issuer is a single named Entra tenant
 * (`https://login.microsoftonline.com/<tenant id>/v2.0`, not common,
 * organizations or consumers) and the token comes from that tenant (`tid`),
 * only that tenant's admins can set its users' UPN and mail, so they are
 * taken as is. That is how a single-tenant Entra app registration signs in,
 * without the optional `email`/`xms_edov` claims.
 * Anything else throws, which refuses the sign-in.
 */
type Claims = Record<string, unknown>;

const isTrue = (value: unknown) => value === true || value === 'true';
const text = (value: unknown) => (typeof value === 'string' ? value.trim() : '');

const ENTRA_TENANT_ISSUER = /^https:\/\/login\.microsoftonline\.com\/([0-9a-f-]{36})\/v2\.0\/?$/i;
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/** The tenant id of a single-tenant Entra issuer, else undefined. */
function singleTenant(issuer: string | undefined): string | undefined {
  return issuer?.match(ENTRA_TENANT_ISSUER)?.[1]?.toLowerCase();
}

export function adminSsoUserMapping(claims: Claims, options: { issuer?: string } = {}) {
  const tenant = singleTenant(options.issuer);
  if (tenant && text(claims.tid).toLowerCase() === tenant) {
    const email = (text(claims.email) || text(claims.preferred_username)).toLowerCase();
    if (!EMAIL.test(email)) throw new Error('[oidc-sso] the ID token has no email or email-shaped UPN');
    return names(claims, email);
  }
  const email = text(claims.email).toLowerCase();
  if (!email) throw new Error('[oidc-sso] the ID token has no email claim (preferred_username is not used)');
  const verified = 'xms_edov' in claims || typeof claims.tid === 'string' ? isTrue(claims.xms_edov) : isTrue(claims.email_verified);
  if (!verified) throw new Error('[oidc-sso] the provider does not say the email is verified (email_verified / xms_edov)');
  return names(claims, email);
}

function names(claims: Claims, email: string) {
  const fullName = text(claims.name);
  const parts = fullName ? fullName.split(/\s+/) : [];
  return {
    email,
    firstName: text(claims.given_name) || parts[0] || '',
    lastName: text(claims.family_name) || parts.slice(1).join(' '),
  };
}
