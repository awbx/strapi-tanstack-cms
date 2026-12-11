/**
 * `pnpm cms-types` boots Strapi with a fixed environment for the values that
 * change the OpenAPI spec, so a developer's shell or apps/strapi/.env gives
 * the same output as CI.
 */
import { describe, expect, it } from 'vitest'
import { openApiEnv, SPEC_ENV } from '../src/cms-types/strapi-openapi.js'

describe('openApiEnv', () => {
  const developer = {
    PATH: '/usr/bin',
    AUTH_DEV_OTP: 'true',
    E2E_ROUTES: 'true',
    STRAPI_MCP_ENABLED: 'true',
    CMS_FEATURES_AUTH: 'password',
    CMS_FEATURES_WORKFLOW_EXAMPLE: '1',
    CMS_FEATURES_SEARCH: '0',
    CMS_FEATURES_SOMETHING_NEW: '1',
    DATABASE_CLIENT: 'postgres',
    DATABASE_URL: 'postgres://db',
    APP_KEYS: 'mine',
  }
  const env = openApiEnv(developer, '.tmp/x.db')

  it('overrides the values that add or drop routes', () => {
    for (const [key, value] of Object.entries(SPEC_ENV)) expect(env[key], key).toBe(value)
    expect(env.AUTH_DEV_OTP).toBe('false')
    expect(env.CMS_FEATURES_AUTH).toBe('')
  })

  it('drops switches it does not list and the database settings', () => {
    expect(env).not.toHaveProperty('CMS_FEATURES_SOMETHING_NEW')
    expect(env).not.toHaveProperty('DATABASE_URL')
    expect(env.DATABASE_CLIENT).toBe('sqlite')
    expect(env.DATABASE_FILENAME).toBe('.tmp/x.db')
  })

  it('gives the same result as an empty environment for those values', () => {
    const clean = openApiEnv({ PATH: '/usr/bin' }, '.tmp/x.db')
    for (const key of [...Object.keys(SPEC_ENV), 'NODE_ENV', 'SKIP_SEED', 'OIDC_ENABLED']) {
      expect(env[key], key).toBe(clean[key])
    }
  })

  it('keeps the rest of the environment', () => {
    expect(env.PATH).toBe('/usr/bin')
    expect(env.APP_KEYS).toBe('mine')
  })
})
