// $api (no auth yet: the auth client is added by the auth work stream).
export {
  createStrapiApi,
  serializeStrapiQuery,
  type ContentData,
  type ContentInit,
  type ContentQueryKey,
  type StrapiApi,
  type StrapiApiOptions,
  type StrapiFetchClient,
  type StrapiQueryClient,
} from "./api";
export { isStrapiError, validationIssues, type StrapiError, type StrapiValidationIssue } from "./error";
export type * from "./types";
export type { paths, components, operations } from "./generated/openapi";
export type {
  BlocksContent,
  DocumentResponse,
  ListResponse,
  OffsetPaginationMeta,
  PagePaginationMeta,
  StrapiMediaFormat,
} from "./populate";
export * from "./generated/presets";
export type { Middleware } from "openapi-fetch";
