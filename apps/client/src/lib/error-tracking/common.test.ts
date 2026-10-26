import type { Event } from "@sentry/node";
import { describe, expect, it } from "vitest";

import { claimReport, scrubEvent } from "./common.js";

function eventWith(overrides: Event): Event {
  return { event_id: "abc", ...overrides };
}

describe("scrubEvent", () => {
  it("removes auth and cookie headers", () => {
    const event = scrubEvent(
      eventWith({
        request: {
          headers: {
            Authorization: "Bearer abc.def",
            Cookie: "session=1",
            "Set-Cookie": "session=1; HttpOnly",
            "x-api-key": "k",
            "User-Agent": "vitest",
          },
        },
      }),
    );

    expect(event.request?.headers).toEqual({ "User-Agent": "vitest" });
  });

  it("drops request bodies and cookies", () => {
    const event = scrubEvent(
      eventWith({
        request: { data: { password: "p" }, cookies: { session: "s" }, method: "POST" },
      }),
    );

    expect(event.request).not.toHaveProperty("data");
    expect(event.request).not.toHaveProperty("cookies");
    expect(event.request?.method).toBe("POST");
  });

  it("redacts sensitive query params in urls", () => {
    const event = scrubEvent(
      eventWith({ request: { url: "https://x.test/cb?code=123&page=2&access_token=t" } }),
    );

    expect(event.request?.url).toBe(
      "https://x.test/cb?code=[Filtered]&page=2&access_token=[Filtered]",
    );
  });

  it("redacts credential-shaped keys and values in extra and breadcrumbs", () => {
    const jwt = "eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxIn0.c2lnbmF0dXJl";
    const event = scrubEvent(
      eventWith({
        extra: { nested: { clientSecret: "s", note: `got ${jwt}` }, count: 2 },
        breadcrumbs: [{ message: "Authorization: Bearer xyz", data: { refreshToken: "r" } }],
      }),
    );

    expect(event.extra).toEqual({
      nested: { clientSecret: "[Filtered]", note: "got [Filtered]" },
      count: 2,
    });
    expect(event.breadcrumbs?.[0]).toMatchObject({
      message: "Authorization: Bearer [Filtered]",
      data: { refreshToken: "[Filtered]" },
    });
  });

  it("keeps only the user id", () => {
    const event = scrubEvent(
      eventWith({ user: { id: "u1", email: "a@b.c", ip_address: "1.2.3.4" } }),
    );

    expect(event.user).toEqual({ id: "u1" });
  });
});

describe("claimReport", () => {
  it("claims an error object once", () => {
    const error = new Error("boom");

    expect(claimReport(error)).toBe(true);
    expect(claimReport(error)).toBe(false);
  });

  it("always claims primitives", () => {
    expect(claimReport("boom")).toBe(true);
    expect(claimReport("boom")).toBe(true);
  });
});
