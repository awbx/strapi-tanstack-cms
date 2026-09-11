/**
 * Base URL for Strapi API requests.
 *
 * On the server (SSR) prefer STRAPI_INTERNAL_URL so requests reach Strapi over
 * the internal Docker network; in the browser use the public VITE_STRAPI_URL.
 * Media URLs rendered into HTML must stay public — use VITE_STRAPI_URL for those.
 */
export const STRAPI_API_URL: string =
  (typeof process !== "undefined" && process.env?.STRAPI_INTERNAL_URL) ||
  import.meta.env.VITE_STRAPI_URL ||
  "http://localhost:1337";
