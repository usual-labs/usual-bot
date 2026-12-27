/**
 * Posts on X that replies link to, and their pictures. X's embed data answers no other site's
 * pages, and the page loads nothing from other sites (its Content-Security-Policy), so this server
 * asks: X sees its address, not the browser's. Only a post's number, and only X's picture hosts.
 */
import type { Context } from 'hono'
import { xPostAddress } from '../shared/xPosts.js'

const longestPost = 1_000_000
const longestPicture = 12_000_000

export async function xPost(c: Context, ask: typeof fetch = fetch): Promise<Response> {
  const id = c.req.param('id') ?? ''
  if (!/^[0-9]{1,20}$/.test(id)) return c.json({ error: 'bad_post', message: 'That isn’t a post on X.' }, 400)
  const language = /^[a-z]{2,3}$/.exec(c.req.query('lang') ?? '')?.[0] ?? 'en'
  const answer = await asked(xPostAddress(id, language), 'application/json', longestPost, ask)
  if (!answer) return c.json({ error: 'no_post', message: 'X didn’t show that post.' }, 404)
  try {
    return c.json(JSON.parse(new TextDecoder().decode(answer.body)))
  } catch {
    return c.json({ error: 'no_post', message: 'X didn’t show that post.' }, 404)
  }
}

/** The address of one of X's own pictures, or `null` for anything else. */
export function xPictureAddress(text: string | undefined): string | null {
  try {
    const url = new URL(text ?? '')
    const known = url.protocol === 'https:' && (url.hostname === 'pbs.twimg.com' || url.hostname === 'abs.twimg.com') && !url.port && !url.username
    return known ? url.href : null
  } catch {
    return null
  }
}

export async function xPicture(c: Context, ask: typeof fetch = fetch): Promise<Response> {
  const address = xPictureAddress(c.req.query('url'))
  if (!address) return c.json({ error: 'bad_picture', message: 'That isn’t a picture from X.' }, 400)
  const answer = await asked(address, 'image/*', longestPicture, ask)
  // Never SVG, which could carry a script if it were opened by itself.
  if (!answer || !/^image\/(jpeg|png|webp|gif|avif)\b/.test(answer.type)) return c.json({ error: 'no_picture', message: 'X didn’t show that picture.' }, 404)
  return new Response(answer.body, { headers: { 'content-type': answer.type, 'cache-control': 'private, max-age=86400' } })
}

async function asked(address: string, accept: string, longest: number, ask: typeof fetch): Promise<{ body: ArrayBuffer; type: string } | null> {
  try {
    // No redirects: one could lead to this server's own network.
    const response = await ask(address, { headers: { accept }, redirect: 'error', signal: AbortSignal.timeout(10_000) })
    if (!response.ok || Number(response.headers.get('content-length') ?? 0) > longest) return null
    const body = await response.arrayBuffer()
    return body.byteLength > longest ? null : { body, type: response.headers.get('content-type') ?? '' }
  } catch {
    return null
  }
}
