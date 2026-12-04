/**
 * Typed authorization as code: statements (what can be done to each resource)
 * and roles (who can do it). Strapi enforces them with the
 * `plugin::auth-extras.can` route policy and syncs the roles into
 * users-permissions roles at boot; the client uses them for UI only
 * (`authClient.can`, `<Can>`). Code is the source of truth.
 *
 * An action ending in `:own` only applies to documents the user owns; `:any`
 * applies to every document. A plain action (`create`, `approve`) has no
 * ownership scope.
 *
 * Gated by `FEATURES.auth.accessControl`.
 */

/** Resource name -> the actions that exist for it. */
export type Statement = { readonly [resource: string]: readonly string[] };

/** The actions of one resource. */
export type ActionOf<S extends Statement, R extends keyof S> = S[R][number];

/** One role: per resource, the subset of its actions the role may perform. */
export type RoleStatements<S extends Statement> = {
  readonly [R in keyof S]?: readonly ActionOf<S, R>[];
};

/**
 * Checks a role map against a statement:
 * `export const roles = { ... } satisfies Roles<typeof statement>;`
 */
export type Roles<S extends Statement> = { readonly [role: string]: RoleStatements<S> };

/** An action without its `:own` / `:any` scope: `read:own` -> `read`. */
export type BaseAction<A extends string> = A extends `${infer B}:own` | `${infer B}:any` ? B : A;

/** What a role is allowed: `any` (every document), `own` (only its own) or nothing. */
export type Scope = 'any' | 'own';

const baseOf = (action: string) => action.replace(/:(own|any)$/, '');

/**
 * The scope a role has for `resource`/`action`, or `null` when it has none.
 *
 * - `read`: `any` with a `read` or `read:any` grant, `own` with `read:own`.
 * - `read:any`: `any` with a `read` or `read:any` grant, else `null`.
 * - `read:own`: `own` with any `read` grant (asking for less never needs more).
 */
export function scopeOf<S extends Statement>(
  roleStatements: RoleStatements<S> | undefined,
  resource: keyof S & string,
  action: string,
): Scope | null {
  const granted = (roleStatements?.[resource] ?? []) as readonly string[];
  const base = baseOf(action);
  const any = granted.includes(base) || granted.includes(`${base}:any`);
  const own = granted.includes(`${base}:own`);
  if (action.endsWith(':own')) return any || own ? 'own' : null;
  if (any) return 'any';
  if (action.endsWith(':any')) return null;
  return own ? 'own' : null;
}

/**
 * Whether `role` may perform `action` on `resource` at all (on its own
 * documents at least). For UI gating; the server decides with ownership.
 */
export function roleCan<S extends Statement, R extends Roles<S>>(
  roles: R,
  role: string | null | undefined,
  resource: keyof S & string,
  action: string,
): boolean {
  if (!role || !(role in roles)) return false;
  return scopeOf(roles[role], resource, action) !== null;
}

// ─── Project statements and roles ─────────────────────────────────────────────
// Example from the spec: lead submissions in a review workflow. Replace with
// the project's own resources.

export const statement = {
  leadSubmission: ['create', 'read:own', 'read:any', 'review', 'approve'],
} as const satisfies Statement;

export const roles = {
  member: { leadSubmission: ['create', 'read:own'] },
  reviewer: { leadSubmission: ['read:any', 'review', 'approve'] },
} as const satisfies Roles<typeof statement>;

export type AppStatement = typeof statement;
export type AppRole = keyof typeof roles;
export type AppResource = keyof AppStatement;
export type AppAction<R extends AppResource> = ActionOf<AppStatement, R> | BaseAction<ActionOf<AppStatement, R>>;
