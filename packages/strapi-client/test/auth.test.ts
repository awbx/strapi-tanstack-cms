import { AUTH_ERROR_CODES } from "@cms/strapi-schemas/auth";
import { describe, expect, it, vi } from "vitest";

import { createStrapiApi } from "../src/api";
import {
  authErrorCode,
  createStrapiAuthClient,
  magicLinkClient,
  phoneNumberClient,
  type ServerActionsOf,
} from "../src/auth";

const user = {
  id: 1,
  documentId: "u1",
  username: "ada",
  email: "ada@example.com",
  provider: "local",
  confirmed: true,
  blocked: false,
  phoneNumber: null,
  createdAt: "2026-01-01T00:00:00.000Z",
  updatedAt: "2026-01-01T00:00:00.000Z",
};
const member = { id: 3, documentId: "r3", name: "Member", description: null, type: "member", createdAt: "", updatedAt: "" };

const plugins = [magicLinkClient(), phoneNumberClient()] as const;
type Actions = ServerActionsOf<typeof plugins>;

type Handler = (request: Request) => Response | Promise<Response>;

function setup(handler: Handler = () => Response.json({})) {
  const requests: Request[] = [];
  const fetchMock = vi.fn(async (input: Request) => {
    requests.push(input.clone());
    return handler(input);
  });
  const { fetchClient } = createStrapiApi({ baseUrl: "http://bff.test/api/strapi", fetch: fetchMock as never });
  const signedIn = async () => ({ data: { user }, error: null }) as const;
  const actions = {
    signInEmail: vi.fn(signedIn),
    signUpEmail: vi.fn(async () => ({ data: { user, session: false }, error: null }) as const),
    resetPassword: vi.fn(signedIn),
    changePassword: vi.fn(signedIn),
    socialCallback: vi.fn(async () => ({ data: { user, callbackURL: "/account" }, error: null }) as const),
    signOut: vi.fn(async () => ({ data: { ok: true }, error: null }) as const),
    magicLinkVerify: vi.fn(signedIn),
    phoneVerify: vi.fn(signedIn),
  } satisfies Actions;
  const navigate = vi.fn();
  const authClient = createStrapiAuthClient({
    plugins,
    transport: {
      fetchClient,
      actions,
      navigate,
      socialSignInURL: ({ provider, callbackURL }) => `/auth/social/${provider}?nextUrl=${callbackURL ?? ""}`,
    },
  });
  return { authClient, actions, requests, navigate };
}

const path = (request: Request) => new URL(request.url).pathname;

describe("token-issuing calls go to the server actions", () => {
  it("signIn.email validates, then calls signInEmail", async () => {
    const { authClient, actions, requests } = setup();
    const result = await authClient.signIn.email({ email: "ada@example.com", password: "secret" });
    expect(actions.signInEmail).toHaveBeenCalledWith({ email: "ada@example.com", password: "secret" });
    expect(result.data?.user.role).toBeNull();
    expect(requests).toHaveLength(0);
  });

  it("rejects invalid input without calling anything, as a ValidationError", async () => {
    const { authClient, actions } = setup();
    const result = await authClient.signIn.email({ email: "not an email", password: "" });
    expect(actions.signInEmail).not.toHaveBeenCalled();
    expect(result.error?.error.name).toBe("ValidationError");
    expect(result.error?.error.details.errors?.map((e) => e.path.join("."))).toEqual(["email", "password"]);
  });

  it("each method calls its action", async () => {
    const { authClient, actions } = setup();
    await authClient.signIn.email({ email: "ada@example.com", password: "x" });
    await authClient.signUp.email({ username: "ada", email: "ada@example.com", password: "long enough" });
    await authClient.resetPassword({ code: "c", password: "long enough", passwordConfirmation: "long enough" });
    await authClient.changePassword({ currentPassword: "old one!", password: "new one!", passwordConfirmation: "new one!" });
    await authClient.signIn.socialCallback({ provider: "google" });
    await authClient.magicLink.verify({ token: "t".repeat(32) });
    await authClient.phoneNumber.verify({ phoneNumber: "+212612345678", code: "123456" });
    await authClient.signOut();
    for (const action of Object.values(actions)) expect(action).toHaveBeenCalledTimes(1);
  });

  it("does not reset to mismatched passwords", async () => {
    const { authClient, actions } = setup();
    const result = await authClient.resetPassword({ code: "c", password: "long enough", passwordConfirmation: "other one" });
    expect(actions.resetPassword).not.toHaveBeenCalled();
    expect(result.error?.error.details.errors?.[0]?.path).toEqual(["passwordConfirmation"]);
  });

  it("refuses OTP codes that are not 6 digits", async () => {
    const { authClient, actions } = setup();
    const result = await authClient.phoneNumber.verify({ phoneNumber: "+212612345678", code: "12" });
    expect(actions.phoneVerify).not.toHaveBeenCalled();
    expect(result.error?.error.name).toBe("ValidationError");
  });

  it("tells listeners about sign-in and sign-out", async () => {
    const { authClient } = setup();
    const changes: unknown[] = [];
    authClient.onSessionChange((session) => changes.push(session === undefined ? "refetch" : session?.user.email ?? null));
    await authClient.signIn.email({ email: "ada@example.com", password: "x" });
    await authClient.signOut();
    expect(changes).toEqual(["ada@example.com", "refetch", null]);
  });

  it("a sign-up waiting for email confirmation does not start a session", async () => {
    const { authClient } = setup();
    const changes: unknown[] = [];
    authClient.onSessionChange((session) => changes.push(session));
    const result = await authClient.signUp.email({ username: "ada", email: "ada@example.com", password: "long enough" });
    expect(result.data?.session).toBe(false);
    expect(changes).toEqual([]);
  });

  it("a throwing action becomes an error result", async () => {
    const { authClient, actions } = setup();
    actions.signInEmail.mockRejectedValueOnce(new Error("network down"));
    const result = await authClient.signIn.email({ email: "ada@example.com", password: "x" });
    expect(result.error?.error.message).toBe("network down");
  });
});

describe("other calls go through the fetch client", () => {
  it("signIn.magicLink posts to /auth/magic-link/send", async () => {
    const { authClient, requests } = setup(() => new Response(null, { status: 204 }));
    const result = await authClient.signIn.magicLink({ email: "ada@example.com", callbackURL: "/account" });
    expect(result).toEqual({ data: { ok: true }, error: null });
    expect(requests[0]!.method).toBe("POST");
    expect(path(requests[0]!)).toBe("/api/strapi/auth/magic-link/send");
    expect(await requests[0]!.json()).toEqual({ email: "ada@example.com", callbackURL: "/account" });
  });

  it("refuses an absolute callbackURL (no open redirect)", async () => {
    const { authClient, requests } = setup();
    const result = await authClient.signIn.magicLink({ email: "ada@example.com", callbackURL: "https://evil.test" });
    expect(result.error?.error.name).toBe("ValidationError");
    expect(requests).toHaveLength(0);
  });

  it.each([
    ["phoneNumber.sendOtp", (c: ReturnType<typeof setup>["authClient"]) => c.phoneNumber.sendOtp({ phoneNumber: "+212612345678" }), "/api/strapi/auth/phone/send-otp"],
    ["phoneNumber.link", (c: ReturnType<typeof setup>["authClient"]) => c.phoneNumber.link({ phoneNumber: "+212612345678", code: "123456" }), "/api/strapi/auth/phone/link"],
    ["magicLink.link", (c: ReturnType<typeof setup>["authClient"]) => c.magicLink.link({ token: "t".repeat(32) }), "/api/strapi/auth/magic-link/link"],
    ["forgetPassword", (c: ReturnType<typeof setup>["authClient"]) => c.forgetPassword({ email: "ada@example.com" }), "/api/strapi/auth/forgot-password"],
    ["sendVerificationEmail", (c: ReturnType<typeof setup>["authClient"]) => c.sendVerificationEmail({ email: "ada@example.com" }), "/api/strapi/auth/send-email-confirmation"],
  ])("%s posts to its route", async (_name, call, route) => {
    const { authClient, requests } = setup(() => Response.json({ user }));
    const result = await call(authClient);
    expect(result.error).toBeNull();
    expect(requests[0]!.method).toBe("POST");
    expect(path(requests[0]!)).toBe(route);
  });

  it("listAccounts, listSessions and revokeSession", async () => {
    const { authClient, requests } = setup((request) => {
      if (path(request).endsWith("/auth/identities")) return Response.json({ data: [{ documentId: "i1", provider: "local", createdAt: "" }] });
      if (path(request).endsWith("/auth/sessions")) return Response.json({ data: [{ id: "s1", current: true }] });
      return Response.json({ data: {} });
    });
    expect((await authClient.listAccounts()).data).toEqual([{ documentId: "i1", provider: "local", createdAt: "" }]);
    expect((await authClient.listSessions()).data).toEqual([{ id: "s1", current: true }]);
    expect((await authClient.revokeSession({ id: "s1" })).data).toEqual({ ok: true });
    expect(requests.map((r) => `${r.method} ${path(r)}`)).toEqual([
      "GET /api/strapi/auth/identities",
      "GET /api/strapi/auth/sessions",
      "DELETE /api/strapi/auth/sessions/s1",
    ]);
  });

  it("updateProfile puts the profile, tells listeners, and refuses protected fields locally", async () => {
    const completed = { ...user, firstName: "Ada", profileCompletedAt: "2026-12-01T00:00:00.000Z", role: { type: "member", name: "Member" } };
    const { authClient, requests } = setup(() => Response.json({ user: completed }));
    const listener = vi.fn();
    authClient.onSessionChange(listener);

    const result = await authClient.updateProfile({ firstName: "Ada", complete: true });
    expect(result.data?.user.profileCompletedAt).toBe("2026-12-01T00:00:00.000Z");
    expect(`${requests[0]!.method} ${path(requests[0]!)}`).toBe("PUT /api/strapi/auth/profile");
    expect(await requests[0]!.json()).toEqual({ firstName: "Ada", complete: true });
    expect(listener).toHaveBeenCalledWith({ user: expect.objectContaining({ firstName: "Ada" }) });

    const refused = await authClient.updateProfile({ firstName: "Ada", role: 1 } as never);
    expect(refused.error?.error.name).toBe("ValidationError");
    expect(requests).toHaveLength(1);
  });

  it("getSession reads GET /auth/me (role type and name) and is null when signed out", async () => {
    let signedIn = true;
    const { authClient, requests } = setup(() =>
      signedIn
        ? Response.json({ user: { ...user, phoneNumber: "+212612345678", role: { type: "member", name: "Member" } } })
        : Response.json({ data: null, error: { status: 403, name: "ForbiddenError", message: "Forbidden", details: {} } }, { status: 403 }),
    );
    const session = await authClient.getSession();
    expect(session?.user.role).toEqual({ type: "member", name: "Member" });
    expect(session?.user.phoneNumber).toBe("+212612345678");
    expect(`${requests[0]!.method} ${path(requests[0]!)}`).toBe("GET /api/strapi/auth/me");
    signedIn = false;
    expect(await authClient.getSession()).toBeNull();
  });
});

describe("errors", () => {
  it("keeps the auth-extras code", async () => {
    const { authClient } = setup(() =>
      Response.json(
        {
          data: null,
          error: { status: 400, name: "ApplicationError", message: "exists", details: { code: AUTH_ERROR_CODES.accountExists } },
        },
        { status: 400 },
      ),
    );
    const result = await authClient.phoneNumber.sendOtp({ phoneNumber: "+212612345678" });
    expect(result.error?.error.details.code).toBe("ACCOUNT_EXISTS");
    expect(authErrorCode(result.error)).toBe("ACCOUNT_EXISTS");
  });

  it("drops unknown codes", async () => {
    const { authClient } = setup(() =>
      Response.json({ data: null, error: { status: 400, name: "ApplicationError", message: "x", details: { code: "NOPE" } } }, { status: 400 }),
    );
    const result = await authClient.forgetPassword({ email: "ada@example.com" });
    expect(result.error?.error.details.code).toBeUndefined();
  });

  it("a network failure is an error result", async () => {
    const { authClient } = setup(() => {
      throw new TypeError("fetch failed");
    });
    const result = await authClient.listSessions();
    expect(result.error?.error.status).toBe(502);
  });
});

describe("social and can", () => {
  it("signIn.social navigates to the transport's URL", async () => {
    const { authClient, navigate } = setup();
    const result = await authClient.signIn.social({ provider: "google", callbackURL: "/account" });
    expect(result.data).toEqual({ url: "/auth/social/google?nextUrl=/account", redirect: true });
    expect(navigate).toHaveBeenCalledWith("/auth/social/google?nextUrl=/account");
    expect((await authClient.signIn.social({ provider: "google", callbackURL: "//evil.test" })).error?.error.name).toBe(
      "ValidationError",
    );
  });

  it("can follows the shared roles", () => {
    const { authClient } = setup();
    expect(authClient.can("leadSubmission", "approve", "reviewer")).toBe(true);
    expect(authClient.can("leadSubmission", "approve", member)).toBe(false);
    expect(authClient.can("leadSubmission", "create", { type: "member" })).toBe(true);
    expect(authClient.can("leadSubmission", "read", "member")).toBe(true);
    expect(authClient.can("leadSubmission", "create", null)).toBe(false);
    // No role given and no session loaded in a browser.
    expect(authClient.can("leadSubmission", "create")).toBe(false);
  });
});
