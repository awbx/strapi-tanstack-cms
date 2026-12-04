import { describe, expectTypeOf, it } from "vitest";

import type { StrapiFetchClient } from "../src/api";
import {
  createStrapiAuthClient,
  magicLinkClient,
  phoneNumberClient,
  type AuthErrorCode,
  type ServerActionsOf,
  type StrapiAuthError,
} from "../src/auth";

declare const fetchClient: StrapiFetchClient;
const plugins = [magicLinkClient(), phoneNumberClient()] as const;
declare const actions: ServerActionsOf<typeof plugins>;

const authClient = createStrapiAuthClient({
  plugins,
  transport: { fetchClient, actions, socialSignInURL: () => "/" },
});

describe("auth client types", () => {
  it("types the session user, phone number and role included", () => {
    const { data } = authClient.useSession();
    expectTypeOf(data!.user.phoneNumber).toEqualTypeOf<string | null | undefined>();
    expectTypeOf(data!.user.role).toEqualTypeOf<{
      id: number;
      documentId: string;
      name: string;
      description: string | null;
      type: string;
      createdAt: string;
      updatedAt: string;
      publishedAt?: string | null | undefined;
    } | null>();
    expectTypeOf(authClient.useSession().error).toEqualTypeOf<StrapiAuthError | null>();
  });

  it("checks resources and actions against the shared statement", () => {
    authClient.can("leadSubmission", "approve");
    authClient.can("leadSubmission", "read");
    // @ts-expect-error not an action of leadSubmission
    authClient.can("leadSubmission", "approvee");
    // @ts-expect-error not a resource
    authClient.can("invoice", "create");
  });

  it("types inputs from the zod schemas", () => {
    // @ts-expect-error password is required
    void authClient.signIn.email({ email: "a@b.co" });
    // @ts-expect-error code is required
    void authClient.phoneNumber.verify({ phoneNumber: "+212612345678" });
    void authClient.signIn.magicLink({ email: "a@b.co", callbackURL: "/account" });
  });

  it("types errors with the auth-extras codes", async () => {
    const result = await authClient.signIn.email({ email: "a@b.co", password: "x" });
    if (result.error) expectTypeOf(result.error.error.details.code).toEqualTypeOf<AuthErrorCode | undefined>();
    else expectTypeOf(result.data.user.email).toBeString();
  });

  it("has no unlinkAccount (not implemented by auth-extras)", () => {
    // @ts-expect-error unlinkAccount is never
    void authClient.unlinkAccount();
  });

  it("plugin methods exist only with their plugin, and need their server actions", () => {
    const bare = createStrapiAuthClient({
      plugins: [],
      transport: { fetchClient, actions, socialSignInURL: () => "/" },
    });
    // @ts-expect-error magic link plugin not registered
    void bare.signIn.magicLink;
    const { magicLinkVerify: _m, ...withoutMagicLink } = actions;
    void _m;
    createStrapiAuthClient({
      plugins: [magicLinkClient()],
      // @ts-expect-error magicLinkVerify missing
      transport: { fetchClient, actions: withoutMagicLink, socialSignInURL: () => "/" },
    });
  });
});
