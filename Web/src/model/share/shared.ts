/**
 * The web's side of UsualUI/Share (SharedContent, SharedItemSheet) and the app icon's quick
 * actions (App/QuickActions.swift): what the installed app is handed when another app shares to
 * it, and what a shortcut on its icon opens.
 *
 * The manifest's `share_target` posts to `/share`; sw.js keeps what came in the `usualbot-share`
 * cache and opens `/?share=1`, and the page takes it from there once. As on the Mac, nothing is
 * sent from the share: you pick a Bot or room, and it goes into that chat's message box.
 */
// sw.js writes these.
export const shareCache = 'usualbot-share'
export const shareURL = '/__usualbot/shared'
/** A share older than this was meant for another time. */
const shareMs = 10 * 60_000
/** The most a share may put in a message box (`AppLink.textLimit`). */
export const shareTextLimit = 10_000

export interface SharedItem {
  /** What goes in the message box: the shared text, and its title and link when the text doesn't already hold them. */
  text: string
  files: File[]
}

/** Why `item` can't go to `contact`: rooms take text only, like the room's message box. */
export function shareRefusal(item: SharedItem | null, contact: { kind: string }): string | null {
  return contact.kind !== 'agent' && item?.files.length ? 'Rooms take text and links only. Pick a Bot to send files.' : null
}

/** What the page was opened for: a shortcut on the app's icon, or a share. */
export type Launch = { kind: 'waiting' } | { kind: 'new' } | { kind: 'share' }

/** `?open=waiting`, `?open=new` (the manifest's shortcuts) or `?share` (sw.js after a share). */
export function parseLaunch(search: string): Launch | null {
  const query = new URLSearchParams(search)
  if (query.has('share')) return { kind: 'share' }
  const open = query.get('open')
  return open === 'waiting' || open === 'new' ? { kind: open } : null
}

/** The message box's text for what was shared: Android hands a page's title and its link apart from any text. */
export function sharedText({ title = '', text = '', url = '' }: { title?: string; text?: string; url?: string }): string {
  const body = text.trim()
  const parts = [title.trim() && !body.includes(title.trim()) ? title.trim() : '', body, url.trim() && !body.includes(url.trim()) ? url.trim() : ''].filter(Boolean)
  const joined = parts.join('\n')
  return joined.length > shareTextLimit ? joined.slice(0, shareTextLimit) : joined
}

interface StoredShare {
  title?: string
  text?: string
  url?: string
  files?: Array<{ name?: string; type?: string }>
  at?: number
}

/** Takes what sw.js kept from a share, once; `null` when nothing (recent) is there. */
export async function takeShared(storage: Pick<CacheStorage, 'open'> | null = typeof caches === 'undefined' ? null : caches, now = Date.now()): Promise<SharedItem | null> {
  if (!storage) return null
  const cache = await storage.open(shareCache).catch(() => null)
  if (!cache) return null
  const kept = await cache.match(shareURL).catch(() => undefined)
  const stored = kept ? ((await kept.json().catch(() => null)) as StoredShare | null) : null
  const listed = Array.isArray(stored?.files) ? stored.files : []
  const files: File[] = []
  for (const [index, file] of listed.entries()) {
    const body = await cache.match(`${shareURL}/${index}`).catch(() => undefined)
    if (body) files.push(new File([await body.blob()], file.name || `Shared ${index + 1}`, { type: file.type || body.headers.get('content-type') || '' }))
  }
  for (const key of await cache.keys().catch(() => [] as readonly Request[])) await cache.delete(key).catch(() => undefined)
  if (!stored || typeof stored.at !== 'number' || now - stored.at > shareMs) return null
  const text = sharedText(stored)
  return text || files.length ? { text, files } : null
}
