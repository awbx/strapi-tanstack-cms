/**
 * Type tests for the query grammar against the real generated types
 * (articles, pages with the `contentSections` dynamic zone, global).
 */
import { describe, expectTypeOf, test } from "vitest";
import {
  createStrapiApi,
  globalPopulate,
  pagePopulate,
  type Entity,
  type Filters,
  type Populate,
  type Sort,
  type StrapiError,
  type StrapiMediaFormat,
} from "../src";

const { $api, fetchClient } = createStrapiApi({ baseUrl: "http://strapi.test/api" });

type ArticleFields = {
  id: number;
  documentId: string;
  title: string;
  slug: string | null;
  excerpt: string | null;
  content: string | null;
  readingTime: number | null;
  createdAt: string;
  updatedAt: string;
  publishedAt: string | null;
  locale: string;
};

type CategoryFields = {
  id: number;
  documentId: string;
  name: string;
  slug: string | null;
  description: string | null;
  createdAt: string;
  updatedAt: string;
  publishedAt: string | null;
  locale: string;
};

describe("populate", () => {
  test("nothing populated: relations, media, components are absent", () => {
    const { data } = $api.useSuspenseQuery("get", "/articles");
    const article = data.data[0];
    expectTypeOf(article).toEqualTypeOf<ArticleFields>();
    // @ts-expect-error category is not populated
    article.category;
    // @ts-expect-error coverImage is not populated
    article.coverImage;
    expectTypeOf(data.meta.pagination.pageCount).toEqualTypeOf<number>();
  });

  test("true: relation present, its own relations absent", () => {
    const { data } = $api.useSuspenseQuery("get", "/articles", {
      params: { query: { populate: { category: true } } },
    });
    const category = data.data[0].category;
    expectTypeOf(category).toEqualTypeOf<CategoryFields | null>();
    // @ts-expect-error category.articles is not populated
    category?.articles;
    // @ts-expect-error metadata was not asked for
    data.data[0].metadata;
  });

  test("nested populate is recursive", () => {
    const { data } = $api.useSuspenseQuery("get", "/articles", {
      params: { query: { populate: { category: { populate: { articles: { fields: ["title"] } } } } } },
    });
    const articles = data.data[0].category!.articles;
    expectTypeOf(articles).toEqualTypeOf<Array<{ id: number; documentId: string; title: string }>>();
  });

  test("key and key list", () => {
    const one = $api.useSuspenseQuery("get", "/articles", { params: { query: { populate: "category" } } });
    expectTypeOf(one.data.data[0].category).toEqualTypeOf<CategoryFields | null>();
    const list = $api.useSuspenseQuery("get", "/articles", {
      params: { query: { populate: ["category", "coverImage"] } },
    });
    expectTypeOf(list.data.data[0].coverImage!.formats).toEqualTypeOf<Record<string, StrapiMediaFormat> | null>();
    // @ts-expect-error metadata is not in the list
    list.data.data[0].metadata;
  });

  test("'*' populates one level, deeper stays absent", () => {
    const { data } = $api.useSuspenseQuery("get", "/articles", { params: { query: { populate: "*" } } });
    const article = data.data[0];
    expectTypeOf(article.category).toEqualTypeOf<CategoryFields | null>();
    expectTypeOf(article.localizations).toEqualTypeOf<ArticleFields[]>();
    expectTypeOf(article.metadata).toEqualTypeOf<{
      id: number;
      metaTitle: string;
      metaDescription: string;
      twitterCardType: "summary" | "summary_large_image" | "app" | "player";
      twitterUsername: string | null;
      noindex: boolean;
      canonicalUrl: string | null;
    } | null>();
    // @ts-expect-error metadata.shareImage is one level deeper
    article.metadata?.shareImage;
  });

  test("fields picks plus id and documentId", () => {
    const { data } = $api.useSuspenseQuery("get", "/articles", {
      params: { query: { fields: ["title", "slug"], populate: { category: { fields: ["name"] } } } },
    });
    expectTypeOf(data.data[0]).toEqualTypeOf<{
      id: number;
      documentId: string;
      title: string;
      slug: string | null;
      category: { id: number; documentId: string; name: string } | null;
    }>();
    // @ts-expect-error not a field of article
    $api.useSuspenseQuery("get", "/articles", { params: { query: { fields: ["nope"] } } });
    // @ts-expect-error relations are not fields
    $api.useSuspenseQuery("get", "/articles", { params: { query: { fields: ["category"] } } });
  });

  test("unknown populate key", () => {
    // @ts-expect-error nope is not a relation of article
    $api.useSuspenseQuery("get", "/articles", { params: { query: { populate: { nope: true } } } });
    // @ts-expect-error title is a scalar field
    $api.useSuspenseQuery("get", "/articles", { params: { query: { populate: "title" } } });
  });
});

describe("dynamic zones", () => {
  test("`on` gives a discriminated union narrowed per member", () => {
    const { data } = $api.useSuspenseQuery("get", "/pages", {
      params: {
        query: {
          populate: {
            contentSections: {
              on: {
                "sections.hero": { populate: { buttons: true } },
                "sections.rich-text": true,
              },
            },
          },
        },
      },
    });
    for (const section of data.data[0].contentSections) {
      expectTypeOf(section.__component).toEqualTypeOf<"sections.hero" | "sections.rich-text">();
      switch (section.__component) {
        case "sections.hero":
          expectTypeOf(section.buttons).toEqualTypeOf<
            Array<{ id: number; url: string | null; newTab: boolean; text: string | null; type: "primary" | "secondary" | null }>
          >();
          // @ts-expect-error picture was not populated
          section.picture;
          break;
        case "sections.rich-text":
          expectTypeOf(section.content).toEqualTypeOf<string | null>();
          break;
        // @ts-expect-error pricing is not in `on`: not a member of the union
        case "sections.pricing":
          break;
      }
    }
  });

  test("the preset covers every member: exhaustive rendering", () => {
    const { data } = $api.useSuspenseQuery("get", "/pages", { params: { query: { populate: pagePopulate } } });
    type Section = (typeof data.data)[number]["contentSections"][number];
    const assertNever = (value: never) => value;

    const rendersAll = (section: Section) => {
      switch (section.__component) {
        case "sections.hero":
        case "sections.bottom-actions":
        case "sections.feature-columns-group":
        case "sections.feature-rows-group":
        case "sections.testimonials-group":
        case "sections.large-video":
        case "sections.rich-text":
        case "sections.pricing":
        case "sections.lead-form":
        case "sections.articles-section":
        case "sections.events-section":
        case "sections.contact-form":
        case "sections.newsletter-signup":
        case "sections.shared-section":
        case "sections.form":
          return section.__component;
        default:
          return assertNever(section);
      }
    };
    const missesOne = (section: Section) => {
      switch (section.__component) {
        case "sections.hero":
        case "sections.bottom-actions":
        case "sections.feature-columns-group":
        case "sections.feature-rows-group":
        case "sections.testimonials-group":
        case "sections.large-video":
        case "sections.rich-text":
        case "sections.pricing":
        case "sections.lead-form":
        case "sections.articles-section":
        case "sections.contact-form":
        case "sections.newsletter-signup":
        case "sections.shared-section":
          return section.__component;
        default:
          // @ts-expect-error sections.events-section is not rendered
          return assertNever(section);
      }
    };
    void rendersAll;
    void missesOne;

    const page = data.data[0];
    expectTypeOf(page.metadata.shareImage).toMatchTypeOf<{ url: string } | null>();
    const hero = page.contentSections.find((s) => s.__component === "sections.hero");
    if (hero?.__component === "sections.hero") {
      expectTypeOf(hero.picture?.url).toEqualTypeOf<string | undefined>();
      expectTypeOf(hero.buttons).items.toHaveProperty("text");
    }
  });

  test("a component's relation to a content type embeds it: a shared section's sections", () => {
    const { data } = $api.useSuspenseQuery("get", "/pages", { params: { query: { populate: pagePopulate } } });
    type Section = (typeof data.data)[number]["contentSections"][number];
    const section = data.data[0].contentSections[0];
    if (section.__component !== "sections.shared-section") return;
    expectTypeOf(section.sharedSection).toMatchTypeOf<{ documentId: string; name: string } | null>();
    const inner = section.sharedSection!.sections[0];
    // No recursion: a shared section's zone does not take a shared section.
    expectTypeOf(inner.__component).toEqualTypeOf<Exclude<Section["__component"], "sections.shared-section">>();
    if (inner.__component === "sections.hero") {
      expectTypeOf(inner.picture?.url).toEqualTypeOf<string | undefined>();
      expectTypeOf(inner.buttons).items.toHaveProperty("text");
    }
    if (inner.__component === "sections.feature-columns-group") {
      // The type layer's last level: `true`, the media's fields.
      expectTypeOf(inner.features[0].icon.url).toEqualTypeOf<string>();
    }
  });

  test("`true` on a dynamic zone: every member, fields only", () => {
    const { data } = $api.useSuspenseQuery("get", "/pages", {
      params: { query: { populate: { contentSections: true } } },
    });
    const section = data.data[0].contentSections[0];
    if (section.__component === "sections.hero") {
      // @ts-expect-error hero.picture needs its own populate
      section.picture;
      expectTypeOf(section.title).toEqualTypeOf<string | null>();
    }
  });

  test("unknown member in `on`", () => {
    // @ts-expect-error sections.nope is not a member of contentSections
    $api.useSuspenseQuery("get", "/pages", {
      params: { query: { populate: { contentSections: { on: { "sections.nope": true } } } } },
    });
  });
});

describe("single type with a preset", () => {
  test("global", () => {
    const { data } = $api.useSuspenseQuery("get", "/global", { params: { query: { populate: globalPopulate } } });
    const global = data.data;
    expectTypeOf(global.metaTitleSuffix).toEqualTypeOf<string>();
    expectTypeOf(global.navbar!.links).items.toHaveProperty("url");
    expectTypeOf(global.footer!.columns[0].links).items.toHaveProperty("text");
    expectTypeOf(global.favicon!.url).toEqualTypeOf<string>();
    // @ts-expect-error global has no relation called pages
    global.pages;
  });
});

describe("filters", () => {
  test("operators per field type, relations traversable", () => {
    expectTypeOf<{ slug: { $eq: "a" }; category: { name: { $in: ["x"] } } }>().toMatchTypeOf<
      Filters<"api::article.article">
    >();
    $api.useSuspenseQuery("get", "/articles", {
      params: {
        query: {
          filters: {
            slug: { $eq: "hello" },
            title: { $containsi: "x" },
            readingTime: { $gte: 3 },
            publishedAt: { $notNull: true },
            category: { name: { $in: ["news"] } },
            $or: [{ excerpt: "a" }, { excerpt: { $startsWith: "b" } }],
            authors: { slug: { $eq: "ada" } },
          },
        },
      },
    });
  });

  test("$contains on a number", () => {
    // @ts-expect-error readingTime is a number: no string operators
    $api.useSuspenseQuery("get", "/articles", {
      params: { query: { filters: { readingTime: { $contains: 3 } } } },
    });
  });

  test("wrong value type and unknown field", () => {
    // @ts-expect-error readingTime takes numbers
    $api.useSuspenseQuery("get", "/articles", {
      params: { query: { filters: { readingTime: { $eq: "3" } } } },
    });
    // @ts-expect-error nope is not a field of article
    $api.useSuspenseQuery("get", "/articles", {
      params: { query: { filters: { nope: { $eq: 1 } } } },
    });
    // @ts-expect-error category has no field called title
    $api.useSuspenseQuery("get", "/articles", {
      params: { query: { filters: { category: { title: { $eq: "x" } } } } },
    });
  });
});

describe("sort", () => {
  test("literal union of field:asc|desc", () => {
    expectTypeOf<"publishedAt:desc">().toMatchTypeOf<Sort<"api::article.article">>();
    $api.useSuspenseQuery("get", "/articles", { params: { query: { sort: ["publishedAt:desc", "title"] } } });
  });

  test("unknown sort field", () => {
    // @ts-expect-error nope is not a field of article
    $api.useSuspenseQuery("get", "/articles", {
      params: { query: { sort: ["nope:asc"] } },
    });
    // @ts-expect-error only asc and desc
    $api.useSuspenseQuery("get", "/articles", {
      params: { query: { sort: "title:up" } },
    });
  });
});

describe("depth cap", () => {
  test("five levels; the fifth only takes `true`", () => {
    type Five = {
      category: { populate: { articles: { populate: { category: { populate: { articles: { populate: { category: true } } } } } } } };
    };
    expectTypeOf<Five>().toMatchTypeOf<Populate<"api::article.article">>();
    type Six = {
      category: {
        populate: { articles: { populate: { category: { populate: { articles: { populate: { category: { populate: "*" } } } } } } } };
      };
    };
    // @ts-expect-error a sixth level is refused
    expectTypeOf<Six>().toMatchTypeOf<Populate<"api::article.article">>();
  });
});

describe("$api wiring", () => {
  test("queryOptions narrows and tags the key", () => {
    const options = $api.queryOptions("get", "/articles", {
      params: { query: { populate: { category: true }, pagination: { page: 1, pageSize: 10 } } },
    });
    type Data = Awaited<ReturnType<typeof options.queryFn>>;
    expectTypeOf<Data["data"][number]["category"]>().toEqualTypeOf<CategoryFields | null>();
    expectTypeOf(options.queryKey[1]).toEqualTypeOf<"/articles">();
  });

  test("offset pagination changes meta.pagination", () => {
    const { data } = $api.useSuspenseQuery("get", "/articles", {
      params: { query: { pagination: { start: 0, limit: 5 } } },
    });
    expectTypeOf(data.meta.pagination).toEqualTypeOf<{ start: number; limit: number; total: number }>();
  });

  test("detail route needs the document id", () => {
    const { data } = $api.useSuspenseQuery("get", "/articles/{id}", {
      params: { path: { id: "abc" }, query: { populate: { coverImage: true } } },
    });
    expectTypeOf(data.data.coverImage).toMatchTypeOf<{ url: string } | null>();
    // @ts-expect-error path.id is required
    $api.useSuspenseQuery("get", "/articles/{id}", { params: { query: {} } });
  });

  test("errors are StrapiError", () => {
    const query = $api.useQuery("get", "/articles");
    expectTypeOf(query.error).toEqualTypeOf<StrapiError | null>();
  });

  test("other routes keep their OpenAPI types", () => {
    const options = $api.queryOptions("get", "/upload/files");
    expectTypeOf(options.queryKey[0]).toEqualTypeOf<"get">();
    const mutation = $api.useMutation("post", "/articles");
    type Variables = NonNullable<Parameters<typeof mutation.mutate>[0]>;
    expectTypeOf<{ body: { data: { title: string } } }>().toMatchTypeOf<Variables>();
  });

  test("fetchClient.GET narrows too", async () => {
    const { data } = await fetchClient.GET("/global", { params: { query: { populate: { favicon: true } } } });
    if (data) expectTypeOf(data.data.favicon).toMatchTypeOf<{ url: string } | null>();
  });

  test("Entity helper", () => {
    expectTypeOf<Entity<"api::category.category", { fields: ["name"] }>>().toEqualTypeOf<{
      id: number;
      documentId: string;
      name: string;
    }>();
  });
});
