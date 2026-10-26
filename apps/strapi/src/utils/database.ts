// node-postgres reads sslmode=require as verify-full, unlike libpq. The
// platform's DATABASE_URL asks for require (encrypted) while its server
// certificate comes from the cluster's own CA, which pg does not trust;
// uselibpqcompat gives require libpq's meaning. The URL's sslmode wins over
// knex's ssl option, so it goes in the URL.
export const libpqSSL = (url?: string) => {
  if (!url) return url;
  const u = new URL(url);
  if (u.searchParams.get('sslmode') === 'require' && !u.searchParams.has('uselibpqcompat')) {
    u.searchParams.set('uselibpqcompat', 'true');
  }
  return u.toString();
};
