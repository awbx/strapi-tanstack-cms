/**
 * Boots this Strapi app in-process for integration tests: compiled with the
 * project's tsconfig (as `strapi develop` does), on a throwaway SQLite file,
 * with NODE_ENV=test (config/env/test) and no seed. Also runs a mock OAuth 2
 * provider the test config points `mock` / `untrusted` at.
 */
import { randomUUID } from 'node:crypto';
import { mkdirSync, rmSync } from 'node:fs';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { createRequire } from 'node:module';
import path from 'node:path';

const appDir = path.resolve(import.meta.dirname, '..');

const freePort = () =>
  new Promise<number>((resolve, reject) => {
    const server = http.createServer();
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const { port } = server.address() as AddressInfo;
      server.close(() => resolve(port));
    });
  });

export interface MockProfile {
  id: string;
  email: string;
  emailVerified?: boolean;
  username?: string;
}

/**
 * OAuth 2 provider: /authorize redirects straight back to `redirect_uri` with
 * a code for `nextProfile`; /token only accepts the code with the same
 * `redirect_uri` (as real providers do). `redirectUris` records what was asked.
 */
export async function startMockOAuth() {
  const codes = new Map<string, { profile: MockProfile; redirectUri: string }>();
  const tokens = new Map<string, MockProfile>();
  const state = { nextProfile: null as MockProfile | null, redirectUris: [] as string[] };

  const server = http.createServer(async (req, res) => {
    const url = new URL(req.url ?? '/', 'http://localhost');
    if (url.pathname === '/authorize') {
      const code = randomUUID();
      const redirectUri = url.searchParams.get('redirect_uri')!;
      state.redirectUris.push(redirectUri);
      codes.set(code, { profile: state.nextProfile!, redirectUri });
      const back = new URL(redirectUri);
      back.searchParams.set('code', code);
      back.searchParams.set('state', url.searchParams.get('state') ?? '');
      res.writeHead(302, { location: back.toString() }).end();
      return;
    }
    if (url.pathname === '/token' && req.method === 'POST') {
      let raw = '';
      for await (const chunk of req) raw += chunk;
      const form = new URLSearchParams(raw);
      const entry = codes.get(form.get('code') ?? '');
      codes.delete(form.get('code') ?? '');
      const profile = entry && entry.redirectUri === form.get('redirect_uri') ? entry.profile : undefined;
      if (!profile) {
        res.writeHead(400, { 'content-type': 'application/json' }).end(JSON.stringify({ error: 'invalid_grant' }));
        return;
      }
      const token = randomUUID();
      tokens.set(token, profile);
      res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify({ access_token: token, token_type: 'bearer' }));
      return;
    }
    if (url.pathname === '/userinfo') {
      const profile = tokens.get((req.headers.authorization ?? '').replace(/^Bearer /, ''));
      res.writeHead(profile ? 200 : 401, { 'content-type': 'application/json' }).end(JSON.stringify(profile ?? {}));
      return;
    }
    res.writeHead(404).end();
  });
  const port = await new Promise<number>((resolve) => server.listen(0, '127.0.0.1', () => resolve((server.address() as AddressInfo).port)));
  return { url: `http://127.0.0.1:${port}`, state, close: () => new Promise<void>((r) => server.close(() => r())) };
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export async function startStrapi({ env = {}, beforeListen }: { env?: Record<string, string>; beforeListen?: (strapi: any) => void } = {}) {
  const oauth = await startMockOAuth();
  const port = await freePort();
  const dbFile = `.tmp/test-${randomUUID()}.db`;
  mkdirSync(path.join(appDir, '.tmp'), { recursive: true });
  Object.assign(process.env, {
    NODE_ENV: 'test',
    SKIP_SEED: '1',
    STRAPI_TELEMETRY_DISABLED: 'true',
    DATABASE_CLIENT: 'sqlite',
    DATABASE_FILENAME: dbFile,
    HOST: '127.0.0.1',
    PORT: String(port),
    PUBLIC_URL: `http://127.0.0.1:${port}`,
    APP_KEYS: 'testKey1,testKey2',
    API_TOKEN_SALT: 'test-api-token-salt',
    ADMIN_JWT_SECRET: 'test-admin-jwt-secret',
    TRANSFER_TOKEN_SALT: 'test-transfer-token-salt',
    ENCRYPTION_KEY: 'test-encryption-key',
    JWT_SECRET: 'test-jwt-secret',
    MOCK_OAUTH_URL: oauth.url,
    AUTH_DEV_OTP: 'true',
    OIDC_ENABLED: 'false',
    ...env,
  });

  // CommonJS build: Strapi's ESM build does not load under plain Node.
  const { compileStrapi, createStrapi } = createRequire(import.meta.url)('@strapi/strapi');
  const context = await compileStrapi({ appDir });
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const strapi: any = await createStrapi(context).load();
  // Routes added here are mounted with the rest when the server listens.
  beforeListen?.(strapi);
  await new Promise<void>((resolve) => strapi.server.listen(port, '127.0.0.1', () => resolve()));

  return {
    strapi,
    /** require() of compiled app code (dist/), e.g. the plugin's modules. */
    requireDist: (file: string) => createRequire(import.meta.url)(path.join(context.distDir, file)),
    url: `http://127.0.0.1:${port}`,
    oauth,
    async stop() {
      await strapi.destroy();
      await oauth.close();
      for (const suffix of ['', '-wal', '-shm', '-journal']) {
        rmSync(path.join(appDir, `${dbFile}${suffix}`), { force: true });
      }
    },
  };
}

/** Minimal cookie jar + JSON helpers over fetch (no redirects followed). */
export function client(baseUrl: string) {
  const cookies = new Map<string, string>();
  const store = (res: Response) => {
    for (const header of res.headers.getSetCookie()) {
      const [pair] = header.split(';');
      const index = pair.indexOf('=');
      cookies.set(pair.slice(0, index).trim(), pair.slice(index + 1).trim());
    }
  };
  const cookieHeader = () => [...cookies].map(([k, v]) => `${k}=${v}`).join('; ');

  async function request(method: string, url: string, { body, token, headers = {} }: { body?: unknown; token?: string; headers?: Record<string, string> } = {}) {
    const absolute = url.startsWith('http') ? url : `${baseUrl}${url}`;
    const sameOrigin = absolute.startsWith(baseUrl);
    const res = await fetch(absolute, {
      method,
      redirect: 'manual',
      headers: {
        ...(body !== undefined && { 'content-type': 'application/json' }),
        ...(token && { authorization: `Bearer ${token}` }),
        ...(sameOrigin && cookies.size && { cookie: cookieHeader() }),
        ...headers,
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    if (sameOrigin) store(res);
    const text = await res.text();
    let json: any = null; // eslint-disable-line @typescript-eslint/no-explicit-any
    try {
      json = text ? JSON.parse(text) : null;
    } catch {
      json = text;
    }
    return { status: res.status, body: json, location: res.headers.get('location') };
  }

  return {
    get: (url: string, opts?: Parameters<typeof request>[2]) => request('GET', url, opts),
    post: (url: string, body?: unknown, opts?: Parameters<typeof request>[2]) => request('POST', url, { ...opts, body }),
    request,
  };
}
