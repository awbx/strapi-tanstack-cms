/**
 * `createStrapiApi`: openapi-fetch + openapi-react-query over the generated
 * `paths`, with GET typings on content type routes replaced so the response
 * narrows to the `populate` / `fields` literal passed in `params.query`.
 */
import type {
  DataTag,
  QueryClient,
  SkipToken,
  UseQueryOptions,
  UseQueryResult,
  UseSuspenseQueryOptions,
  UseSuspenseQueryResult,
} from "@tanstack/react-query";
import createFetchClient, { type Client, type ClientOptions, type Middleware } from "openapi-fetch";
import createQueryClient, { type OpenapiQueryClient } from "openapi-react-query";
import qs from "qs";
import type { StrapiError } from "./error";
import type { paths } from "./generated/openapi";
import type { ContentPath, ContentPathUID, ContentResponse, Query } from "./types";

type Media = `${string}/${string}`;

// ─── content type GET routes ──────────────────────────────────────────────────

type DetailPath = { [P in ContentPath]: P extends `${string}/{id}` ? P : never }[ContentPath];
type CollectionPath = Exclude<ContentPath, DetailPath>;

/** `init` of a content type GET: `params.query` is the typed Strapi query. */
export type ContentInit<P extends ContentPath> = P extends DetailPath ? DetailInit<P> : CollectionInit<P>;
type CollectionInit<P extends ContentPath> = {
  params?: { query?: Query<ContentPathUID<P>> };
  headers?: HeadersInit;
};
type DetailInit<P extends ContentPath> = {
  params: { path: { id: string }; query?: Query<ContentPathUID<P>> };
  headers?: HeadersInit;
};

type QueryOf<I> = I extends { params?: { query?: infer Q } } ? (unknown extends Q ? {} : NonNullable<Q>) : {};

/** Response body of `GET path` called with `init`. */
export type ContentData<P extends ContentPath, I> = ContentResponse<P, QueryOf<I>>;

/** `$api` query key; `queryClient.getQueryData(key)` is typed through the tag. */
export type ContentQueryKey<P extends ContentPath, I> = DataTag<readonly ["get", P, I], ContentData<P, I>, StrapiError>;

type Selected<Data, O> = O extends { select: (data: Data) => infer R } ? R : Data;

type ContentQueryOptionsResult<P extends ContentPath, I, O> = Omit<
  UseQueryOptions<ContentData<P, I>, StrapiError, Selected<ContentData<P, I>, O>, ContentQueryKey<P, I>>,
  "queryFn" | "queryKey"
> & {
  queryKey: ContentQueryKey<P, I>;
  queryFn: Exclude<
    UseQueryOptions<ContentData<P, I>, StrapiError, Selected<ContentData<P, I>, O>, ContentQueryKey<P, I>>["queryFn"],
    SkipToken | undefined
  >;
};

type QueryOpts<P extends ContentPath, I, O> = Omit<
  UseQueryOptions<ContentData<P, I>, StrapiError, Selected<ContentData<P, I>, O>, readonly ["get", P, I]>,
  "queryKey" | "queryFn"
>;
type SuspenseOpts<P extends ContentPath, I, O> = Omit<
  UseSuspenseQueryOptions<ContentData<P, I>, StrapiError, Selected<ContentData<P, I>, O>, readonly ["get", P, I]>,
  "queryKey" | "queryFn"
>;

interface ContentQueryOptions {
  <P extends CollectionPath, const I extends CollectionInit<P> = {}, O extends QueryOpts<P, I, O> = {}>(
    method: "get",
    path: P,
    init?: I,
    options?: O,
  ): ContentQueryOptionsResult<P, I, O>;
  <P extends DetailPath, const I extends DetailInit<P>, O extends QueryOpts<P, I, O> = {}>(
    method: "get",
    path: P,
    init: I,
    options?: O,
  ): ContentQueryOptionsResult<P, I, O>;
}

interface ContentUseQuery {
  <P extends CollectionPath, const I extends CollectionInit<P> = {}, O extends QueryOpts<P, I, O> = {}>(
    method: "get",
    path: P,
    init?: I,
    options?: O,
    queryClient?: QueryClient,
  ): UseQueryResult<Selected<ContentData<P, I>, O>, StrapiError>;
  <P extends DetailPath, const I extends DetailInit<P>, O extends QueryOpts<P, I, O> = {}>(
    method: "get",
    path: P,
    init: I,
    options?: O,
    queryClient?: QueryClient,
  ): UseQueryResult<Selected<ContentData<P, I>, O>, StrapiError>;
}

interface ContentUseSuspenseQuery {
  <P extends CollectionPath, const I extends CollectionInit<P> = {}, O extends SuspenseOpts<P, I, O> = {}>(
    method: "get",
    path: P,
    init?: I,
    options?: O,
    queryClient?: QueryClient,
  ): UseSuspenseQueryResult<Selected<ContentData<P, I>, O>, StrapiError>;
  <P extends DetailPath, const I extends DetailInit<P>, O extends SuspenseOpts<P, I, O> = {}>(
    method: "get",
    path: P,
    init: I,
    options?: O,
    queryClient?: QueryClient,
  ): UseSuspenseQueryResult<Selected<ContentData<P, I>, O>, StrapiError>;
}

/** The generated paths without the content type GETs (typed above instead). */
export type OtherPaths = {
  [P in keyof paths]: P extends ContentPath ? Omit<paths[P], "get"> & { get?: never } : paths[P];
};

/** openapi-react-query client whose content type GETs narrow on `populate`/`fields`. */
export interface StrapiQueryClient {
  queryOptions: ContentQueryOptions & OpenapiQueryClient<OtherPaths, Media>["queryOptions"];
  useQuery: ContentUseQuery & OpenapiQueryClient<OtherPaths, Media>["useQuery"];
  useSuspenseQuery: ContentUseSuspenseQuery & OpenapiQueryClient<OtherPaths, Media>["useSuspenseQuery"];
  /** Not narrowed: responses use the OpenAPI types. */
  useInfiniteQuery: OpenapiQueryClient<paths, Media>["useInfiniteQuery"];
  useMutation: OpenapiQueryClient<paths, Media>["useMutation"];
}

// ─── fetch client ─────────────────────────────────────────────────────────────

type ContentFetchResult<P extends ContentPath, I> =
  | { data: ContentData<P, I>; error?: never; response: Response }
  | { data?: never; error: StrapiError; response: Response };

interface ContentGet {
  <P extends CollectionPath, const I extends CollectionInit<P> = {}>(path: P, init?: I): Promise<ContentFetchResult<P, I>>;
  <P extends DetailPath, const I extends DetailInit<P>>(path: P, init: I): Promise<ContentFetchResult<P, I>>;
}

/** openapi-fetch client; `GET` on content type routes narrows like `$api`. */
export type StrapiFetchClient = Omit<Client<paths, Media>, "GET"> & {
  GET: ContentGet & Client<OtherPaths, Media>["GET"];
};

// ─── factory ──────────────────────────────────────────────────────────────────

export interface StrapiApiOptions {
  /**
   * Strapi REST base URL including `/api`: `/api/strapi` in the browser (BFF
   * proxy), `${STRAPI_INTERNAL_URL}/api` on the server.
   */
  baseUrl: string;
  /** openapi-fetch middleware, in order (e.g. one that adds `Authorization`). */
  middleware?: Middleware | Middleware[];
  fetch?: ClientOptions["fetch"];
  headers?: ClientOptions["headers"];
}

export interface StrapiApi {
  fetchClient: StrapiFetchClient;
  $api: StrapiQueryClient;
}

/** Strapi query strings use qs bracket syntax (`populate[category][fields][0]=name`). */
export function serializeStrapiQuery(query: Record<string, unknown>): string {
  return qs.stringify(query, { encodeValuesOnly: true, skipNulls: true });
}

export function createStrapiApi({ baseUrl, middleware, fetch, headers }: StrapiApiOptions): StrapiApi {
  const fetchClient = createFetchClient<paths, Media>({
    baseUrl,
    fetch,
    headers,
    querySerializer: serializeStrapiQuery,
  });
  for (const m of [middleware ?? []].flat()) fetchClient.use(m);
  const $api = createQueryClient(fetchClient);
  return {
    fetchClient: fetchClient as unknown as StrapiFetchClient,
    $api: $api as unknown as StrapiQueryClient,
  };
}
