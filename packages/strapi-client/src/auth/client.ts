/**
 * `createStrapiAuthClient`: a better-auth-shaped client for Strapi
 * users-permissions and the auth-extras plugin. A thin layer: inputs are
 * checked with the `@cms/strapi-schemas/auth` zod schemas, token-issuing calls
 * go to server actions the app provides (server functions that keep the
 * tokens in httpOnly cookies), the rest to the typed fetch client (the BFF
 * proxy in the browser).
 *
 * Plugins are always registered with every option on, so the client's type is
 * complete for every consumer; disabled methods are gated by the server (routes
 * not registered) and the UI (`AUTH_FEATURES`).
 */
import { roleCan, roles, type AppAction, type AppResource } from "@cms/shared/auth-access";
import {
  changePasswordSchema,
  forgotPasswordSchema,
  oauthCallbackSchema,
  profileUpdateSchema,
  resetPasswordSchema,
  sendEmailConfirmationSchema,
  signInEmailSchema,
  signInSocialSchema,
  signUpEmailSchema,
  type ChangePassword,
  type ForgotPassword,
  type OAuthCallback,
  type ProfileUpdate,
  type ResetPassword,
  type SendEmailConfirmation,
  type SignInEmail,
  type SignInSocial,
  type SignUpEmail,
} from "@cms/strapi-schemas/auth";
import { useQuery, useQueryClient, type QueryClient, type UseQueryResult } from "@tanstack/react-query";
import { useEffect } from "react";

import type { StrapiFetchClient } from "../api";
import { fail, ok, toAuthError, validationError } from "./errors";
import type {
  AuthIdentity,
  AuthResult,
  AuthSessionEntry,
  CoreServerActions,
  Session,
  SessionUser,
  ServerSignedIn,
  ServerSignedUp,
  SignedIn,
  SignedUp,
  SocialSignedIn,
  StrapiAuthError,
  StrapiAuthTransport,
} from "./types";

// ─── helpers shared with plugins ──────────────────────────────────────────────

interface Issue {
  path: PropertyKey[];
  message: string;
}

/** Anything with zod's `safeParse` (the `@cms/strapi-schemas/auth` schemas). */
export interface InputSchema<T> {
  safeParse(input: unknown): { success: true; data: T } | { success: false; error: { issues: readonly Issue[] } };
}

/** The user as the API returns it (role populated, an id, or absent) -> `SessionUser` (role: type and name only). */
export function toSessionUser(user: unknown): SessionUser {
  const raw = user as Omit<SessionUser, "role"> & { role?: unknown };
  const role = raw.role && typeof raw.role === "object" ? (raw.role as { type?: unknown; name?: unknown }) : null;
  return {
    ...raw,
    role: role && typeof role.type === "string" ? { type: role.type, name: typeof role.name === "string" ? role.name : role.type } : null,
  };
}

/** What plugins get to build their methods with. */
export interface AuthClientContext<Actions> {
  fetchClient: StrapiFetchClient;
  actions: Actions;
  /**
   * Checks `input` with `schema`, then runs `fn` with the parsed value.
   * Invalid input, thrown errors and Strapi errors all end up in `error`.
   */
  run<I, T>(schema: InputSchema<I>, input: unknown, fn: (parsed: I) => Promise<AuthResult<T>>): Promise<AuthResult<T>>;
  /** Turns an openapi-fetch result into an `AuthResult`. */
  fromFetch<T, R = T>(
    call: Promise<{ data?: T; error?: unknown; response: Response }>,
    map?: (data: T) => R,
  ): Promise<AuthResult<R>>;
  /** The session changed: `Session` when known, `null` when signed out, `undefined` to refetch. */
  sessionChanged(session?: Session | null): void;
}

export interface StrapiAuthClientPlugin<Id extends string = string, Actions = unknown, Extension = unknown> {
  id: Id;
  /** Type-only: the server actions the plugin needs from the transport. */
  readonly $actions?: Actions;
  extend(context: AuthClientContext<Actions>): Extension;
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type AnyPlugin = StrapiAuthClientPlugin<string, any, any>;
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type UnionToIntersection<U> = (U extends any ? (x: U) => void : never) extends (x: infer I) => void ? I : never;
type PluginActions<P> = P extends StrapiAuthClientPlugin<string, infer A, unknown> ? A : never;
type PluginExtension<P> = P extends StrapiAuthClientPlugin<string, unknown, infer E> ? E : never;

/** The server actions a client with `Plugins` needs. */
export type ServerActionsOf<Plugins extends readonly AnyPlugin[]> = CoreServerActions &
  UnionToIntersection<PluginActions<Plugins[number]>>;

// ─── the core client ──────────────────────────────────────────────────────────

/**
 * The session's query key. Under `['get', '/auth/me']` so a mutation that
 * names that `$api` prefix (`meta.invalidates`) refreshes the session too;
 * the last element keeps it apart from `$api`'s own `/auth/me` queries,
 * whose data has another shape (`{ user }`).
 */
export const SESSION_QUERY_KEY = ["get", "/auth/me", { session: true }] as const;

/** A role, by its users-permissions type (`member`), or a role object. */
export type RoleLike = string | { type: string } | null | undefined;

export interface CoreAuthClient {
  signIn: {
    email(input: SignInEmail): Promise<AuthResult<SignedIn>>;
    /** Full-page redirect into the provider's grant flow; back on `callbackURL` (a local path). */
    social(input: SignInSocial): Promise<AuthResult<{ url: string; redirect: true }>>;
    /** On the OAuth return page: exchanges the grant session for a session (or links the provider when signed in). */
    socialCallback(input: OAuthCallback): Promise<AuthResult<SocialSignedIn>>;
  };
  signUp: {
    email(input: SignUpEmail): Promise<AuthResult<SignedUp>>;
  };
  /** Sends the reset-password email (users-permissions `/auth/forgot-password`). */
  forgetPassword(input: ForgotPassword): Promise<AuthResult<{ ok: true }>>;
  /** Sets the new password from the email's code and signs in. */
  resetPassword(input: ResetPassword): Promise<AuthResult<SignedIn>>;
  /** Signed in: changes the password; other sessions end. */
  changePassword(input: ChangePassword): Promise<AuthResult<SignedIn>>;
  /** Sends the email confirmation again. */
  sendVerificationEmail(input: SendEmailConfirmation): Promise<AuthResult<{ ok: true }>>;
  /** Signed in: adds an OAuth provider to the account (same grant flow as `signIn.social`). */
  linkSocial(input: SignInSocial): Promise<AuthResult<{ url: string; redirect: true }>>;
  /**
   * Signed in: updates the user's own profile (`PUT /auth/profile`); with
   * `complete: true` Strapi marks it complete once every required field
   * holds. The session follows.
   */
  updateProfile(input: ProfileUpdate): Promise<AuthResult<{ user: SessionUser }>>;
  /** The account's sign-in methods (auth-extras identities). */
  listAccounts(): Promise<AuthResult<AuthIdentity[]>>;
  /**
   * Removes a provider from the account (`DELETE /auth/identities/:documentId`).
   * Strapi refuses the last way to sign in (LAST_SIGN_IN_METHOD).
   */
  unlinkAccount(input: { documentId: string }): Promise<AuthResult<{ ok: true }>>;
  /** The user's sessions (devices), the current one first. */
  listSessions(): Promise<AuthResult<AuthSessionEntry[]>>;
  revokeSession(input: { id: string }): Promise<AuthResult<{ ok: true }>>;
  signOut(): Promise<AuthResult<{ ok: true }>>;

  /**
   * The current session (auth-extras `GET /auth/me`: the user with its
   * role's type and name, without granting `role.find`), null when signed out.
   */
  getSession(): Promise<Session | null>;
  sessionQueryKey: typeof SESSION_QUERY_KEY;
  sessionQueryOptions(): {
    queryKey: typeof SESSION_QUERY_KEY;
    queryFn: () => Promise<Session | null>;
  };
  /** TanStack Query: the session, kept in step with sign-in and sign-out through this client. */
  useSession(): UseQueryResult<Session | null, StrapiAuthError>;
  /** Called after every sign-in, sign-out or account change made through this client. */
  onSessionChange(listener: (session: Session | null | undefined) => void): () => void;

  /**
   * Whether `role` may do `action` on `resource` (`@cms/shared/auth-access`).
   * UI only: Strapi decides. Without `role`, the role of the session last
   * loaded in this browser (always false on the server).
   */
  can<R extends AppResource>(resource: R, action: AppAction<R>, role?: RoleLike): boolean;

  $Infer: { Session: Session; User: SessionUser };
}

export type StrapiAuthClient<Plugins extends readonly AnyPlugin[]> = CoreAuthClient &
  UnionToIntersection<PluginExtension<Plugins[number]>>;

export interface StrapiAuthClientOptions<Plugins extends readonly AnyPlugin[]> {
  plugins: Plugins;
  transport: StrapiAuthTransport<NoInfer<ServerActionsOf<Plugins>>>;
}

const roleType = (role: RoleLike) => (typeof role === "string" ? role : role?.type);

/** Merges plugin extensions into the client, one level deep (`signIn.magicLink` next to `signIn.email`). */
function merge(target: Record<string, unknown>, extension: Record<string, unknown>) {
  for (const [key, value] of Object.entries(extension)) {
    const current = target[key];
    target[key] =
      current && typeof current === "object" && value && typeof value === "object" ? { ...current, ...value } : value;
  }
}

export function createStrapiAuthClient<const Plugins extends readonly AnyPlugin[]>({
  plugins,
  transport,
}: StrapiAuthClientOptions<Plugins>): StrapiAuthClient<Plugins> {
  const { fetchClient, actions } = transport;
  const listeners = new Set<(session: Session | null | undefined) => void>();
  const isBrowser = typeof window !== "undefined";
  /** Browser only: on the server one client serves every request. */
  let lastRole: string | undefined;

  const sessionChanged = (session?: Session | null) => {
    if (isBrowser && session !== undefined) lastRole = session?.user.role?.type;
    for (const listener of listeners) listener(session);
  };

  const run: AuthClientContext<unknown>["run"] = async (schema, input, fn) => {
    const parsed = schema.safeParse(input);
    if (!parsed.success) return { data: null, error: validationError(parsed.error.issues) };
    try {
      return await fn(parsed.data);
    } catch (error) {
      return fail(error);
    }
  };

  const fromFetch: AuthClientContext<unknown>["fromFetch"] = async (call, map) => {
    try {
      const { data, error, response } = await call;
      if (error !== undefined || !response.ok) return fail(error ?? {}, response.status);
      return ok(map ? map(data as never) : (data as never));
    } catch (error) {
      return fail(error, 502);
    }
  };

  /** A server action's result, with the session listeners told about a new session. */
  const signedIn = async <T extends ServerSignedIn | ServerSignedUp>(
    result: Promise<AuthResult<T>>,
  ): Promise<AuthResult<Omit<T, "user"> & { user: SessionUser }>> => {
    const settled = await result;
    if (!settled.data) return { data: null, error: toAuthError(settled.error) };
    const user = toSessionUser(settled.data.user);
    if (!("session" in settled.data) || settled.data.session) {
      sessionChanged({ user });
      // Sign-in answers carry the role as an id at most: refetch it populated.
      sessionChanged(undefined);
    }
    return ok({ ...settled.data, user });
  };

  const social = (input: SignInSocial) =>
    run(signInSocialSchema, input, async ({ provider, callbackURL }) => {
      const url = transport.socialSignInURL({ provider, callbackURL });
      (transport.navigate ?? ((to: string) => globalThis.location.assign(to)))(url);
      return ok({ url, redirect: true as const });
    });

  const getSession = async (): Promise<Session | null> => {
    const { data, error, response } = await fetchClient.GET("/auth/me");
    if (response.status === 401 || response.status === 403) {
      if (isBrowser) lastRole = undefined;
      return null;
    }
    if (error !== undefined || !data) throw toAuthError(error ?? {}, response.status);
    const session = { user: toSessionUser(data.user) };
    if (isBrowser) lastRole = session.user.role?.type;
    return session;
  };

  const sessionQueryOptions = () => ({ queryKey: SESSION_QUERY_KEY, queryFn: getSession });

  /** Query clients with a mounted `useSession`, told about session changes. */
  const queryClients = new Map<QueryClient, number>();
  listeners.add((session) => {
    for (const queryClient of queryClients.keys()) {
      if (session !== undefined) queryClient.setQueryData(SESSION_QUERY_KEY, session);
      else void queryClient.invalidateQueries({ queryKey: SESSION_QUERY_KEY });
    }
  });

  const core: CoreAuthClient = {
    signIn: {
      email: (input) => run(signInEmailSchema, input, (parsed) => signedIn(actions.signInEmail(parsed))),
      social,
      socialCallback: (input) => run(oauthCallbackSchema, input, (parsed) => signedIn(actions.socialCallback(parsed))),
    },
    signUp: {
      email: (input) => run(signUpEmailSchema, input, (parsed) => signedIn(actions.signUpEmail(parsed))),
    },
    forgetPassword: (input) =>
      run(forgotPasswordSchema, input, (body) =>
        fromFetch(fetchClient.POST("/auth/forgot-password", { body }), () => ({ ok: true as const })),
      ),
    resetPassword: (input) => run(resetPasswordSchema, input, (parsed) => signedIn(actions.resetPassword(parsed))),
    changePassword: (input) => run(changePasswordSchema, input, (parsed) => signedIn(actions.changePassword(parsed))),
    sendVerificationEmail: (input) =>
      run(sendEmailConfirmationSchema, input, (body) =>
        fromFetch(fetchClient.POST("/auth/send-email-confirmation", { body }), () => ({ ok: true as const })),
      ),
    linkSocial: social,
    updateProfile: (input) =>
      run(profileUpdateSchema, input, async (body) => {
        const result = await fromFetch(fetchClient.PUT("/auth/profile", { body }), (data) => ({ user: toSessionUser(data.user) }));
        if (result.data) sessionChanged({ user: result.data.user });
        return result;
      }),
    unlinkAccount: async ({ documentId }) => {
      if (typeof documentId !== "string" || !documentId) {
        return { data: null, error: validationError([{ path: ["documentId"], message: "Required" }]) };
      }
      return fromFetch(
        // The generated spec does not declare the path parameter.
        fetchClient.DELETE("/auth/identities/{documentId}", { params: { path: { documentId } } } as never),
        () => ({ ok: true as const }),
      );
    },
    listAccounts: () =>
      fromFetch(fetchClient.GET("/auth/identities"), (body) => (body as { data: AuthIdentity[] }).data),
    listSessions: () =>
      fromFetch(fetchClient.GET("/auth/sessions"), (body) => (body as unknown as { data: AuthSessionEntry[] }).data),
    revokeSession: async ({ id }) => {
      if (typeof id !== "string" || !id) {
        return { data: null, error: validationError([{ path: ["id"], message: "Required" }]) };
      }
      return fromFetch(
        // The generated spec does not declare the path parameter.
        fetchClient.DELETE("/auth/sessions/{sessionId}", { params: { path: { sessionId: id } } } as never),
        () => ({ ok: true as const }),
      );
    },
    signOut: async () => {
      try {
        const result = await actions.signOut();
        sessionChanged(null);
        return result;
      } catch (error) {
        return fail(error);
      }
    },

    getSession,
    sessionQueryKey: SESSION_QUERY_KEY,
    sessionQueryOptions,
    useSession() {
      const queryClient = useQueryClient();
      useEffect(() => {
        queryClients.set(queryClient, (queryClients.get(queryClient) ?? 0) + 1);
        return () => {
          const count = (queryClients.get(queryClient) ?? 1) - 1;
          if (count > 0) queryClients.set(queryClient, count);
          else queryClients.delete(queryClient);
        };
      }, [queryClient]);
      return useQuery<Session | null, StrapiAuthError>(sessionQueryOptions());
    },
    onSessionChange(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },

    can(resource, action, role) {
      const type = role === undefined ? lastRole : roleType(role);
      return roleCan(roles, type, resource, action);
    },

    $Infer: undefined as never,
  };

  const context: AuthClientContext<unknown> = { fetchClient, actions, run, fromFetch, sessionChanged };
  const client = core as unknown as Record<string, unknown>;
  for (const plugin of plugins) {
    merge(client, plugin.extend(context) as Record<string, unknown>);
  }
  return client as unknown as StrapiAuthClient<Plugins>;
}

