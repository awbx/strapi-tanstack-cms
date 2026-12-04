import { QueryClient } from "@tanstack/react-query";
import { describe, expect, test } from "vitest";
import { createStrapiApi, isStrapiError, pagePopulate, serializeStrapiQuery, validationIssues } from "../src";

function mockFetch(status: number, body: unknown) {
  const calls: Request[] = [];
  const fetch = async (input: Request) => {
    calls.push(input);
    return new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
  };
  return { fetch, calls };
}

describe("serializeStrapiQuery", () => {
  test("qs bracket syntax Strapi parses", () => {
    const query = serializeStrapiQuery({
      populate: { category: { fields: ["name"] }, contentSections: { on: { "sections.hero": true } } },
      filters: { slug: { $eq: "a b" } },
      sort: ["publishedAt:desc"],
      pagination: { page: 2 },
    });
    expect(decodeURIComponent(query).split("&")).toEqual([
      "populate[category][fields][0]=name",
      "populate[contentSections][on][sections.hero]=true",
      "filters[slug][$eq]=a b",
      "sort[0]=publishedAt:desc",
      "pagination[page]=2",
    ]);
  });
});

describe("createStrapiApi", () => {
  test("baseUrl, query string and middleware", async () => {
    const { fetch, calls } = mockFetch(200, { data: [], meta: { pagination: { page: 1, pageSize: 25, pageCount: 0, total: 0 } } });
    const { $api } = createStrapiApi({
      baseUrl: "http://strapi.test/api",
      fetch,
      middleware: {
        onRequest({ request }) {
          request.headers.set("authorization", "Bearer t");
          return request;
        },
      },
    });
    const queryClient = new QueryClient();
    const data = await queryClient.fetchQuery(
      $api.queryOptions("get", "/pages", { params: { query: { populate: pagePopulate, filters: { slug: "home" } } } }),
    );
    expect(data.meta.pagination.page).toBe(1);
    const url = new URL(calls[0].url);
    expect(url.origin + url.pathname).toBe("http://strapi.test/api/pages");
    expect(url.searchParams.get("filters[slug]")).toBe("home");
    expect(url.searchParams.get("populate[contentSections][on][sections.hero][populate][buttons][populate]")).toBe("*");
    expect(calls[0].headers.get("authorization")).toBe("Bearer t");
  });

  test("errors reject with the StrapiError body", async () => {
    const body = {
      data: null,
      error: {
        status: 400,
        name: "ValidationError",
        message: "1 error occurred",
        details: { errors: [{ path: ["metadata", "metaTitle"], message: "required", name: "ValidationError" }] },
      },
    };
    const { fetch } = mockFetch(400, body);
    const { $api } = createStrapiApi({ baseUrl: "http://strapi.test/api", fetch });
    const error = await new QueryClient({ defaultOptions: { queries: { retry: false } } })
      .fetchQuery($api.queryOptions("get", "/global"))
      .catch((e: unknown) => e);
    expect(isStrapiError(error)).toBe(true);
    expect(validationIssues(error)).toEqual([{ path: "metadata.metaTitle", message: "required" }]);
  });
});
