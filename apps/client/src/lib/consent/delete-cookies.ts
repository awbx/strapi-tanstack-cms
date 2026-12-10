/*
 * Deletes cookies by name in the browser when consent is withdrawn. A cookie
 * can only be deleted with the domain and path it was set with, which
 * document.cookie does not tell: every likely one is tried (no domain, the
 * host, each parent domain; path /).
 */
export function cookieNames(header: string): string[] {
  return header
    .split(';')
    .map((pair) => pair.trim().split('=')[0]!)
    .filter(Boolean)
}

/** The Domain values to try for a host: `a.b.example.com` → itself, `b.example.com`, `example.com` (not a bare TLD). */
export function domainCandidates(hostname: string): string[] {
  if (!hostname.includes('.') || /^[\d.]+$/.test(hostname)) return []
  const parts = hostname.split('.')
  const out: string[] = []
  for (let i = 0; i < parts.length - 1; i++) out.push(parts.slice(i).join('.'))
  return out
}

/** Deletes every cookie whose name matches; returns the names it expired. */
export function deleteCookies(match: (name: string) => boolean, doc: Document = document): string[] {
  const names = cookieNames(doc.cookie).filter(match)
  const domains = ['', ...domainCandidates(doc.location?.hostname ?? '').map((domain) => `; Domain=${domain}`)]
  for (const name of names) {
    for (const domain of domains) {
      doc.cookie = `${name}=; Path=/; Max-Age=0; Expires=Thu, 01 Jan 1970 00:00:00 GMT${domain}`
    }
  }
  return names
}
