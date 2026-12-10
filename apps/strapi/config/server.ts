export default ({ env }) => ({
  host: env('HOST', '0.0.0.0'),
  port: env.int('PORT', 1337),
  // Public URL of the site (e.g. https://example.com). Used for absolute links
  // such as password resets and SSO redirects.
  url: env('PUBLIC_URL', ''),
  // Trust X-Forwarded-* from the reverse proxy so ctx.request.secure and the
  // client IP are correct (admin auth cookies are only `Secure` over https).
  proxy: {
    koa: env.bool('IS_PROXIED', false),
    // Only the nearest proxy's X-Forwarded-For entry is trusted (anti-spoofing).
    maxIpsCount: env.int('PROXY_MAX_IPS_COUNT', 1),
  },
  app: {
    keys: env.array('APP_KEYS'),
  },
  // Strapi cron: runs scheduled publishing every minute (plugin
  // publish-schedule). Safe on every replica. CRON_ENABLED=false stops it on
  // this process (the integration tests run the tick by hand).
  cron: {
    enabled: env.bool('CRON_ENABLED', true),
  },
  // No daily npm check for a newer Strapi: the cluster refuses the call
  // (registry.npmjs.org) and raises a blocked-egress alert.
  logger: {
    updates: { enabled: false },
  },
  // Strapi's MCP server at POST /mcp, for AI clients (Claude Code, Cursor) to
  // read and edit content with an admin token's permissions. Off by default.
  // https://docs.strapi.io/cms/features/strapi-mcp-server
  mcp: {
    enabled: env.bool('STRAPI_MCP_ENABLED', false),
    connectTimeoutMs: env.int('STRAPI_MCP_CONNECT_TIMEOUT_MS', 5000),
    requestTimeoutMs: env.int('STRAPI_MCP_REQUEST_TIMEOUT_MS', 60000),
  },
});
