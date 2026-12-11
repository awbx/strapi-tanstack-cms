/**
 * The example workflow's content types. Plain objects (not schema.json) so
 * tsc compiles them with the rest of the plugin, and everything stays in this
 * folder (removing it removes them).
 *
 * Relationships shown here (README, "Relationships in this example"):
 * - site ← oneToMany / manyToOne → location: bidirectional, nested
 *   (`request.location.site` is populated in one query)
 * - request → location: manyToOne, unidirectional
 * - request.items: repeatable component `workflow-example.request-item` with a
 *   manyToOne to equipment (a relation inside a component, ../components.ts)
 * - request → users (watchers): manyToMany, unidirectional, private
 * - request ← oneToMany / manyToOne → comment: bidirectional
 * - comment → user / admin::user (authors), request → admin::user (reviewer)
 * - request → api::category.category (tags): manyToMany, unidirectional, so
 *   nothing is added to the app's category schema
 *
 * Requests and comments are managed in the plugin's admin page and hidden
 * from the Content Manager; sites, locations and equipment are reference data
 * editors keep in the Content Manager.
 */

const hidden = {
  'content-manager': { visible: false },
  'content-type-builder': { visible: false },
};
const referenceData = {
  'content-type-builder': { visible: false },
};

export const SITE_UID = 'plugin::workflow-example.site';
export const LOCATION_UID = 'plugin::workflow-example.location';
export const EQUIPMENT_UID = 'plugin::workflow-example.equipment';
export const REQUEST_UID = 'plugin::workflow-example.request';
export const COMMENT_UID = 'plugin::workflow-example.comment';
export const ITEM_COMPONENT_UID = 'workflow-example.request-item';

const site = {
  schema: {
    kind: 'collectionType',
    collectionName: 'workflow_example_sites',
    info: { singularName: 'site', pluralName: 'sites', displayName: 'Site (workflow example)' },
    options: { draftAndPublish: false },
    pluginOptions: referenceData,
    attributes: {
      name: { type: 'string', required: true, maxLength: 120 },
      address: { type: 'string', maxLength: 250 },
      locations: { type: 'relation', relation: 'oneToMany', target: LOCATION_UID, mappedBy: 'site' },
    },
  },
};

const location = {
  schema: {
    kind: 'collectionType',
    collectionName: 'workflow_example_locations',
    info: { singularName: 'location', pluralName: 'locations', displayName: 'Location (workflow example)' },
    options: { draftAndPublish: false },
    pluginOptions: referenceData,
    attributes: {
      name: { type: 'string', required: true, maxLength: 120 },
      capacity: { type: 'integer', min: 0 },
      kind: { type: 'enumeration', enum: ['room', 'storage', 'venue'], required: true, default: 'room' },
      site: { type: 'relation', relation: 'manyToOne', target: SITE_UID, inversedBy: 'locations' },
    },
  },
};

const equipment = {
  schema: {
    kind: 'collectionType',
    collectionName: 'workflow_example_equipment',
    info: { singularName: 'equipment', pluralName: 'equipments', displayName: 'Equipment (workflow example)' },
    options: { draftAndPublish: false },
    pluginOptions: referenceData,
    attributes: {
      name: { type: 'string', required: true, maxLength: 120 },
      sku: { type: 'string', required: true, unique: true, maxLength: 40 },
      /** Units available: an item's quantity may not exceed it. */
      stock: { type: 'integer', required: true, min: 0, default: 0 },
    },
  },
};

const request = {
  schema: {
    kind: 'collectionType',
    collectionName: 'workflow_example_requests',
    info: { singularName: 'request', pluralName: 'requests', displayName: 'Request (workflow example)' },
    options: { draftAndPublish: false },
    pluginOptions: hidden,
    attributes: {
      kind: { type: 'enumeration', enum: ['room', 'equipment', 'event'], required: true },
      title: { type: 'string', maxLength: 120 },
      description: { type: 'text', maxLength: 2000 },
      neededOn: { type: 'date' },
      location: { type: 'relation', relation: 'manyToOne', target: LOCATION_UID },
      items: { type: 'component', repeatable: true, component: ITEM_COMPONENT_UID },
      contactName: { type: 'string', maxLength: 100 },
      contactEmail: { type: 'email' },
      contactPhone: { type: 'string', maxLength: 16 },
      /** Not `status`: reserved in Strapi 5 (draft/published). The routes answer it as `status`. */
      requestStatus: {
        type: 'enumeration',
        enum: ['draft', 'submitted', 'in_review', 'changes_requested', 'approved', 'rejected'],
        required: true,
        default: 'draft',
      },
      /** `{ from, to, at, by: 'user' | 'staff', note? }[]`, appended on every transition. */
      history: { type: 'json' },
      /** The staff note the user sees (changes requested, rejected, approved). */
      lastNote: { type: 'text' },
      submitter: { type: 'relation', relation: 'manyToOne', target: 'plugin::users-permissions.user', private: true },
      watchers: { type: 'relation', relation: 'manyToMany', target: 'plugin::users-permissions.user', private: true },
      comments: { type: 'relation', relation: 'oneToMany', target: COMMENT_UID, mappedBy: 'request' },
      reviewer: { type: 'relation', relation: 'manyToOne', target: 'admin::user', private: true },
      tags: { type: 'relation', relation: 'manyToMany', target: 'api::category.category' },
    },
  },
};

const comment = {
  schema: {
    kind: 'collectionType',
    collectionName: 'workflow_example_comments',
    info: { singularName: 'comment', pluralName: 'comments', displayName: 'Comment (workflow example)' },
    options: { draftAndPublish: false },
    pluginOptions: hidden,
    attributes: {
      body: { type: 'text', required: true, maxLength: 2000 },
      authorType: { type: 'enumeration', enum: ['user', 'staff'], required: true },
      author: { type: 'relation', relation: 'manyToOne', target: 'plugin::users-permissions.user', private: true },
      adminAuthor: { type: 'relation', relation: 'manyToOne', target: 'admin::user', private: true },
      request: { type: 'relation', relation: 'manyToOne', target: REQUEST_UID, inversedBy: 'comments' },
    },
  },
};

export default { site, location, equipment, request, comment };
