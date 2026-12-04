/**
 * The populate-aware type layer bound to this project's generated ContentTypes.
 */
import type { ContentTypePaths, ContentTypes } from "./generated/content-types";
import type {
  DocumentResponse,
  Filters as FiltersOf,
  ListResponse,
  PopulateInput,
  Resolve,
  Sort as SortOf,
  StrapiQuery,
} from "./populate";

export type { ComponentUID, ContentTypePaths, ContentTypes, ContentTypeUID } from "./generated/content-types";

export type UID = keyof ContentTypes & string;

/** `populate` value for `U`; presets are `as const satisfies Populate<U>`. */
export type Populate<U extends UID> = PopulateInput<ContentTypes, U>;
export type Filters<U extends UID> = FiltersOf<ContentTypes, U>;
export type Sort<U extends UID> = SortOf<ContentTypes, U>;
export type Query<U extends UID> = StrapiQuery<ContentTypes, U>;

/** One entry of `U` as returned for query `Q`. */
export type Entity<U extends UID, Q = {}> = Resolve<ContentTypes, U, Q>;

export type ContentPath = keyof ContentTypePaths;
export type ContentPathUID<P extends ContentPath> = ContentTypePaths[P]["uid"];

/** Response body of a content type GET route for query `Q`. */
export type ContentResponse<P extends ContentPath, Q = {}> = ContentTypePaths[P]["kind"] extends "list"
  ? ListResponse<Entity<ContentPathUID<P>, Q>, Q>
  : DocumentResponse<Entity<ContentPathUID<P>, Q>>;
