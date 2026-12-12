/**
 * The template's optional features and their switches (the CMS_FEATURES_*
 * variables of packages/shared/src/features.ts). A feature that is not kept
 * is switched off in the generated .env files; the workflow example is
 * removed from the code instead.
 */

export const FEATURES = ['accounts', 'search', 'forms', 'newsletter', 'consent', 'workflow-example'] as const;
export type Feature = (typeof FEATURES)[number];

/** Sign-in methods and access control: the items of CMS_FEATURES_AUTH. */
export const AUTH_METHODS = ['password', 'magic-link', 'phone-otp', 'access-control'] as const;
export type AuthMethod = (typeof AUTH_METHODS)[number];

export const FEATURE_LABELS: Record<Feature, { label: string; hint: string }> = {
  accounts: { label: 'Accounts', hint: 'end-user sign-in, profiles, roles' },
  search: { label: 'Site search', hint: 'Meilisearch' },
  forms: { label: 'Form builder', hint: 'forms, submissions, webhooks' },
  newsletter: { label: 'Newsletter', hint: 'double opt-in, provider sync' },
  consent: { label: 'Cookie consent', hint: 'banner and consent-gated analytics' },
  'workflow-example': { label: 'Workflow example', hint: 'example request approval; unchecked: its code is removed' },
};

export const AUTH_METHOD_LABELS: Record<AuthMethod, { label: string; hint: string }> = {
  password: { label: 'Email and password', hint: 'with email confirmation' },
  'magic-link': { label: 'Magic link', hint: 'sign-in link by email, needs SMTP' },
  'phone-otp': { label: 'Phone code', hint: 'code by SMS, needs an SMS gateway in production' },
  'access-control': { label: 'Access control', hint: 'typed roles and permissions' },
};

/** The template's defaults (FEATURES in packages/shared/src/features.ts); the example is removed. */
export const DEFAULT_FEATURES: Feature[] = ['search', 'forms', 'newsletter', 'consent'];
export const DEFAULT_AUTH_METHODS: AuthMethod[] = ['password'];

const SIGN_IN_METHODS: AuthMethod[] = ['password', 'magic-link', 'phone-otp'];

export interface FeatureChoice {
  features: Feature[];
  /** When `accounts` is kept. */
  authMethods: AuthMethod[];
}

/** Problems with a choice (an error each), empty when it is fine. */
export function validateFeatures({ features, authMethods }: FeatureChoice): string[] {
  const errors: string[] = [];
  for (const feature of features) if (!FEATURES.includes(feature)) errors.push(`Unknown feature "${feature}" (use ${FEATURES.join(', ')}).`);
  for (const method of authMethods) if (!AUTH_METHODS.includes(method)) errors.push(`Unknown sign-in method "${method}" (use ${AUTH_METHODS.join(', ')}).`);
  if (features.includes('accounts') && !authMethods.some((method) => SIGN_IN_METHODS.includes(method))) {
    errors.push(`Accounts need at least one sign-in method (${SIGN_IN_METHODS.join(', ')}).`);
  }
  return errors;
}

/** Notes worth printing about a choice (not errors). */
export function featureNotes({ features, authMethods }: FeatureChoice): string[] {
  const notes: string[] = [];
  if (features.includes('workflow-example') && !features.includes('accounts')) {
    notes.push('The workflow example needs accounts: it is kept, but stays inactive until CMS_FEATURES_AUTH is on.');
  }
  if (features.includes('accounts') && authMethods.includes('magic-link')) notes.push('Magic links need SMTP (SMTP_HOST in the .env files).');
  if (features.includes('accounts') && authMethods.includes('phone-otp')) {
    notes.push('Phone codes need a real SMS gateway in production (apps/strapi/src/auth.ts); in development the code is logged.');
  }
  if (features.includes('search')) notes.push('Site search needs Meilisearch: `docker compose up -d meilisearch meilisearch-keys` for `pnpm dev`.');
  return notes;
}

/**
 * The CMS_FEATURES_* values for a choice. Every switch is written, so the
 * .env files say what is on. CMS_FEATURES_WORKFLOW_EXAMPLE only when the
 * example is kept (removed, its switch is gone too).
 */
export function featureEnv({ features, authMethods }: FeatureChoice): Record<string, string> {
  const on = (feature: Feature) => (features.includes(feature) ? '1' : '0');
  const auth = features.includes('accounts') ? AUTH_METHODS.filter((method) => authMethods.includes(method)).join(',') : '0';
  const env: Record<string, string> = {
    CMS_FEATURES_AUTH: auth,
    CMS_FEATURES_SEARCH: on('search'),
    CMS_FEATURES_FORMS: on('forms'),
    CMS_FEATURES_NEWSLETTER: on('newsletter'),
    CMS_FEATURES_CONSENT: on('consent'),
  };
  if (features.includes('workflow-example')) env.CMS_FEATURES_WORKFLOW_EXAMPLE = '1';
  return env;
}
