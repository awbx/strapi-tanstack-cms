/*
 * Where the stack is. The defaults are a stack on this machine; the compose
 * runner (docker-compose.e2e.yml) shares the client container's network, so
 * the client is localhost:3000 there too and the others go by service name.
 */
export const CLIENT_URL = process.env.E2E_BASE_URL ?? 'http://localhost:3000'
export const STRAPI_URL = process.env.E2E_STRAPI_URL ?? 'http://localhost:1337'
export const MAILPIT_URL = process.env.E2E_MAILPIT_URL ?? 'http://localhost:8025'

/** Strapi admin the role test signs in as (registered on first use in a fresh database). */
export const STRAPI_ADMIN = {
  email: process.env.E2E_ADMIN_EMAIL ?? 'e2e-admin@example.com',
  password: process.env.E2E_ADMIN_PASSWORD ?? 'E2e-admin-password-1',
}
