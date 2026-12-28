/**
 * Whether Cloudflare Access let this request in. Access stands before `/versions` already; checking
 * what it signed again here keeps the page shut when its application is missing or set up wrong.
 */
const decode = (part) => Uint8Array.from(atob(part.replaceAll('-', '+').replaceAll('_', '/')), (letter) => letter.charCodeAt(0))
const json = (part) => JSON.parse(new TextDecoder().decode(decode(part)))

/** `getKeys` is for the tests; the real ones are the team's own. */
export async function isLetIn(request, env, getKeys = teamKeys) {
  const { ACCESS_TEAM: team, ACCESS_AUD: audience } = env
  const token = request.headers.get('cf-access-jwt-assertion')
  if (!team || !audience || !token) return false
  try {
    const [head, body, signature, ...rest] = token.split('.')
    if (!signature || rest.length > 0) return false
    const { alg, kid } = json(head)
    if (alg !== 'RS256') return false
    const key = (await getKeys(team)).find((each) => each.kid === kid)
    if (!key) return false
    const algorithm = { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }
    const imported = await crypto.subtle.importKey('jwk', { kty: key.kty, n: key.n, e: key.e }, algorithm, false, ['verify'])
    if (!(await crypto.subtle.verify(algorithm, imported, decode(signature), new TextEncoder().encode(`${head}.${body}`)))) return false
    const { iss, aud, exp, nbf = 0, email } = json(body)
    const now = Date.now() / 1000
    // A service's token has no email: only people come here.
    return iss === `https://${team}` && [aud].flat().includes(audience) && exp > now && nbf <= now + 60 && Boolean(email)
  } catch (error) {
    // Why, never the token.
    console.warn('Versions page refused:', error instanceof Error ? error.name : 'unknown')
    return false
  }
}

async function teamKeys(team) {
  const answer = await fetch(`https://${team}/cdn-cgi/access/certs`, { cf: { cacheTtl: 300 } })
  if (!answer.ok) throw new Error('No keys')
  return (await answer.json()).keys
}
