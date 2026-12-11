/*
 * A stand-in OpenID Connect provider for the e2e stack (docker-compose.e2e.yml,
 * service `mock-oidc`): no real Microsoft or Google in CI. Baked into its
 * image (no bind mount). Node, no dependencies.
 *
 * Two issuers, shaped like the real ones for auth-extras' presets:
 *   /google                           Google-like (email_verified)
 *   /ms/<MS_TENANT>/v2.0              Microsoft single tenant (tid, oid, xms_edov)
 *
 * GET /authorize shows a consent page: the test types who signs in (subject,
 * email, name, whether the email is verified) or presses Cancel; the browser
 * goes back to the client's redirect_uri with a code (or error=access_denied).
 * POST /token checks the client secret, the redirect_uri, the PKCE verifier
 * and single use, then returns an RS256 ID token with the nonce.
 */
import crypto from 'node:crypto'
import http from 'node:http'

const PORT = Number(process.env.PORT ?? 9400)
const BASE = (process.env.MOCK_OIDC_BASE ?? `http://mock-oidc:${PORT}`).replace(/\/+$/, '')
const MS_TENANT = process.env.MS_TENANT ?? '11111111-2222-3333-4444-555555555555'
const CLIENTS = {
  [process.env.GOOGLE_CLIENT_ID ?? 'e2e-google']: { secret: process.env.GOOGLE_CLIENT_SECRET ?? 'e2e-google-secret', kind: 'google' },
  [process.env.MICROSOFT_CLIENT_ID ?? 'e2e-microsoft']: { secret: process.env.MICROSOFT_CLIENT_SECRET ?? 'e2e-microsoft-secret', kind: 'microsoft' },
}
const ISSUERS = { google: `${BASE}/google`, microsoft: `${BASE}/ms/${MS_TENANT}/v2.0` }

const { privateKey, publicKey } = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 })
const jwk = { ...publicKey.export({ format: 'jwk' }), kid: 'e2e-1', use: 'sig', alg: 'RS256' }
const codes = new Map()

const b64 = (value) => Buffer.from(JSON.stringify(value)).toString('base64url')
const escape = (value) => String(value ?? '').replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`)

function idToken(claims) {
  const input = `${b64({ alg: 'RS256', kid: 'e2e-1', typ: 'JWT' })}.${b64(claims)}`
  return `${input}.${crypto.sign('sha256', Buffer.from(input), privateKey).toString('base64url')}`
}

const discovery = (issuer) => ({
  issuer,
  authorization_endpoint: `${BASE}/authorize`,
  token_endpoint: `${BASE}/token`,
  jwks_uri: `${BASE}/keys`,
  response_types_supported: ['code'],
  code_challenge_methods_supported: ['S256'],
  id_token_signing_alg_values_supported: ['RS256'],
})

function consentPage(params) {
  const client = CLIENTS[params.get('client_id')]
  const hidden = [...params].map(([k, v]) => `<input type="hidden" name="${escape(k)}" value="${escape(v)}">`).join('')
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Mock ${escape(client?.kind)} sign-in</title></head>
<body><main><h1>Mock ${escape(client?.kind)} sign-in</h1>
<form method="post" action="/authorize">${hidden}
<p><label>Subject <input name="sub" required></label></p>
<p><label>Email <input name="email" type="email"></label></p>
<p><label>Given name <input name="given_name"></label></p>
<p><label>Family name <input name="family_name"></label></p>
<p><label><input type="checkbox" name="verified" value="1" checked> Email verified</label></p>
<p><button name="decision" value="allow">Sign in</button> <button name="decision" value="cancel" formnovalidate>Cancel</button></p>
</form></main></body></html>`
}

async function readForm(req) {
  let raw = ''
  for await (const chunk of req) raw += chunk
  return new URLSearchParams(raw)
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url ?? '/', BASE)
  const json = (status, body) => res.writeHead(status, { 'content-type': 'application/json' }).end(JSON.stringify(body))

  if (url.pathname === '/health') return json(200, { ok: true })
  if (url.pathname === '/google/.well-known/openid-configuration') return json(200, discovery(ISSUERS.google))
  if (url.pathname === `/ms/${MS_TENANT}/v2.0/.well-known/openid-configuration`) return json(200, discovery(ISSUERS.microsoft))
  if (url.pathname === '/keys') return json(200, { keys: [jwk] })

  if (url.pathname === '/authorize' && req.method === 'GET') {
    const client = CLIENTS[url.searchParams.get('client_id')]
    if (!client || url.searchParams.get('code_challenge_method') !== 'S256' || !url.searchParams.get('code_challenge')) {
      return res.writeHead(400, { 'content-type': 'text/plain' }).end('bad authorization request')
    }
    return res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }).end(consentPage(url.searchParams))
  }

  if (url.pathname === '/authorize' && req.method === 'POST') {
    const form = await readForm(req)
    const back = new URL(form.get('redirect_uri'))
    back.searchParams.set('state', form.get('state') ?? '')
    if (form.get('decision') !== 'allow') {
      back.searchParams.set('error', 'access_denied')
      return res.writeHead(302, { location: back.toString() }).end()
    }
    const client = CLIENTS[form.get('client_id')]
    const now = Math.floor(Date.now() / 1000)
    const verified = form.get('verified') === '1'
    const claims = {
      iss: ISSUERS[client.kind],
      aud: form.get('client_id'),
      sub: form.get('sub'),
      iat: now,
      exp: now + 300,
      nonce: form.get('nonce'),
      ...(form.get('email') && { email: form.get('email') }),
      ...(form.get('given_name') && { given_name: form.get('given_name') }),
      ...(form.get('family_name') && { family_name: form.get('family_name') }),
      ...(client.kind === 'google'
        ? { email_verified: verified }
        : { tid: MS_TENANT, oid: crypto.createHash('sha256').update(form.get('sub')).digest('hex').slice(0, 32), ...(verified && { xms_edov: true }) }),
    }
    const code = crypto.randomUUID()
    codes.set(code, { claims, clientId: form.get('client_id'), redirectUri: form.get('redirect_uri'), challenge: form.get('code_challenge') })
    back.searchParams.set('code', code)
    return res.writeHead(302, { location: back.toString() }).end()
  }

  if (url.pathname === '/token' && req.method === 'POST') {
    const form = await readForm(req)
    let clientId = form.get('client_id')
    let secret = form.get('client_secret')
    const basic = /^Basic (.+)$/.exec(req.headers.authorization ?? '')
    if (basic) [clientId, secret] = Buffer.from(basic[1], 'base64').toString().split(':').map(decodeURIComponent)
    if (CLIENTS[clientId]?.secret !== secret) return json(401, { error: 'invalid_client' })
    const entry = codes.get(form.get('code'))
    codes.delete(form.get('code'))
    const challenge = crypto.createHash('sha256').update(form.get('code_verifier') ?? '').digest('base64url')
    if (!entry || entry.clientId !== clientId || entry.redirectUri !== form.get('redirect_uri') || entry.challenge !== challenge) {
      return json(400, { error: 'invalid_grant' })
    }
    return json(200, { access_token: crypto.randomUUID(), token_type: 'Bearer', id_token: idToken(entry.claims) })
  }

  res.writeHead(404).end()
})

server.listen(PORT, '0.0.0.0', () => console.log(`mock OIDC provider on ${BASE}`))
