/**
 * Port of HermesKit/Chat/XPost.swift: a post on X that a reply links to, as X's own embedded posts
 * read it: who wrote it, its words, its pictures, and how many replies and likes it has. X answers
 * no other site's pages, so the web asks through its server (`/api/x/posts/…`, server/xPosts.ts);
 * the phone asks X itself (`xPostAddress`).
 */
import { xPostAddress } from '@shared/xPosts'
import { field, isObject, str } from '@/gateway/json'

export interface XPostAuthor {
  name: string
  handle: string
  picture: string | null
  isVerified: boolean
}

/** A photo, or a video's or GIF's still. */
export interface XPostMedia {
  url: string
  width: number
  height: number
  isVideo: boolean
}

export interface XPost {
  id: string
  author: XPostAuthor
  /** Its words as X shows them: a reply's leading @names and the pictures' links left out, and shortened links written out as X writes them. */
  text: string
  created: number | null
  replies: number | null
  likes: number | null
  media: XPostMedia[]
}

export { xPostAddress }

const sites = new Set(['x.com', 'twitter.com', 'mobile.x.com', 'mobile.twitter.com'])

/** The post an address points to: `x.com/<name>/status/<id>`, its twitter.com and mobile forms, and `x.com/i/web/status/<id>`; anything after the ID (`/photo/1`) is the same post. */
export function xPostId(address: string): string | null {
  let url: URL
  try {
    url = new URL(address)
  } catch {
    return null
  }
  if ((url.protocol !== 'https:' && url.protocol !== 'http:') || !sites.has(url.hostname.toLowerCase().replace(/^www\./, ''))) return null
  const parts = url.pathname.split('/').filter((part) => part !== '')
  const status = parts.findIndex((part) => part === 'status' || part === 'statuses')
  if (status < 1 || status > 2) return null
  const id = parts[status + 1] ?? ''
  return /^[0-9]{1,20}$/.test(id) ? id : null
}

const numberOf = (value: unknown): number | null => (typeof value === 'number' && Number.isFinite(value) ? value : null)
const list = (value: unknown): unknown[] => (Array.isArray(value) ? value : [])

/** The post in X's answer; `null` for a deleted, withheld or private post (X's "tombstone"), or anything else. */
export function readXPost(json: unknown): XPost | null {
  if (!isObject(json) || str(field(json, '__typename')) !== 'Tweet') return null
  const id = str(field(json, 'id_str'))
  const user = field(json, 'user')
  const handle = str(field(user, 'screen_name')) ?? ''
  if (!id || handle === '') return null
  const created = Date.parse(str(field(json, 'created_at')) ?? '')
  return {
    id,
    author: {
      name: str(field(user, 'name')) ?? handle,
      handle,
      // X names the 48-pixel picture; the same address with `_200x200` is sharp on any screen.
      picture: str(field(user, 'profile_image_url_https'))?.replace('_normal.', '_200x200.') ?? null,
      // `verified_type`: a business's or government's check.
      isVerified: field(user, 'is_blue_verified') === true || field(user, 'verified') === true || !!str(field(user, 'verified_type'))
    },
    text: words(json),
    created: Number.isNaN(created) ? null : created,
    replies: numberOf(field(json, 'conversation_count')),
    likes: numberOf(field(json, 'favorite_count')),
    media: list(field(json, 'mediaDetails')).flatMap((item) => {
      const address = str(field(item, 'media_url_https'))
      if (!address) return []
      const type = str(field(item, 'type'))
      const size = field(item, 'original_info')
      return [
        {
          // X's mid size, about 1,200 pixels: a reply shows it at most 420 wide.
          url: `${address.split('?')[0]}?name=medium`,
          width: numberOf(field(size, 'width')) ?? 0,
          height: numberOf(field(size, 'height')) ?? 0,
          isVideo: type === 'video' || type === 'animated_gif'
        }
      ]
    })
  }
}

function words(json: unknown): string {
  // In code points: what X shows, without a reply's leading @names or a picture's link.
  let letters = Array.from(str(field(json, 'text')) ?? '')
  const range = list(field(json, 'display_text_range')).map(numberOf)
  const [from, to] = range
  if (range.length === 2 && from !== null && to !== null && from >= 0 && from <= to && to <= letters.length) letters = letters.slice(from, to)
  let text = letters.join('')
  const entities = field(json, 'entities')
  for (const link of list(field(entities, 'urls'))) {
    const url = str(field(link, 'url'))
    if (url) text = text.split(url).join(str(field(link, 'display_url')) ?? str(field(link, 'expanded_url')) ?? url)
  }
  for (const link of list(field(entities, 'media'))) {
    const url = str(field(link, 'url'))
    if (url) text = text.split(url).join('')
  }
  // X escapes these three, as HTML.
  return text.replaceAll('&lt;', '<').replaceAll('&gt;', '>').replaceAll('&amp;', '&').trim()
}

/** "5m ago" or "2h ago" within a day, "Dec 3" this year, "Mar 21, 2006" before. */
export function xPostAge(created: number, now: number, locale?: string): string {
  const seconds = Math.max(0, (now - created) / 1000)
  if (seconds < 86_400) {
    const [value, unit] = seconds < 60 ? ([Math.round(seconds), 'second'] as const) : seconds < 3600 ? ([Math.floor(seconds / 60), 'minute'] as const) : ([Math.floor(seconds / 3600), 'hour'] as const)
    return new Intl.RelativeTimeFormat(locale, { style: 'narrow', numeric: 'always' }).format(-value, unit)
  }
  const sameYear = new Date(created).getFullYear() === new Date(now).getFullYear()
  return new Intl.DateTimeFormat(locale, { month: 'short', day: 'numeric', ...(sameYear ? {} : { year: 'numeric' }) }).format(created)
}

/** "@name · 2h ago", as X writes it under a name. */
export function xPostByline(post: XPost, now: number, locale?: string): string {
  return post.created === null ? `@${post.author.handle}` : `@${post.author.handle} · ${xPostAge(post.created, now, locale)}`
}

/** What a screen reader reads: who, when, the words, then the counts. */
export function xPostSpoken(post: XPost, now: number, locale?: string): string {
  const parts = [`Post on X by ${post.author.name}, @${post.author.handle}`]
  if (post.created !== null) parts.push(xPostAge(post.created, now, locale))
  if (post.text !== '') parts.push(post.text)
  if (post.media.length > 0) parts.push(post.media[0].isVideo ? 'Video' : 'Picture')
  if (post.replies !== null) parts.push(post.replies === 1 ? '1 reply' : `${post.replies} replies`)
  if (post.likes !== null) parts.push(post.likes === 1 ? '1 like' : `${post.likes} likes`)
  return parts.join(', ')
}

/** Enough for a long chat's posts without growing for ever. */
const limit = 100

/** Posts as X last answered, each asked once while the app runs. One that couldn't be read isn't kept, so it's asked again when its card next shows. */
export class XPostStore {
  private posts = new Map<string, XPost>()
  private loading = new Map<string, Promise<XPost | null>>()

  /** `ask` gives X's answer for a post's ID, as JSON, or fails. */
  constructor(private readonly ask: (id: string) => Promise<unknown>) {}

  /** The post, if it was read already: a card scrolled back draws it at once. */
  kept(id: string): XPost | null {
    return this.posts.get(id) ?? null
  }

  post(id: string): Promise<XPost | null> {
    const kept = this.posts.get(id)
    if (kept) return Promise.resolve(kept)
    const running = this.loading.get(id)
    if (running) return running
    const task = this.ask(id)
      .then(readXPost, () => null)
      .then((post) => {
        this.loading.delete(id)
        if (post) {
          this.posts.set(id, post)
          if (this.posts.size > limit) this.posts.delete(this.posts.keys().next().value!)
        }
        return post
      })
    this.loading.set(id, task)
    return task
  }
}

/** The demo's post: it asks X nothing, so its link shows a made-up one. */
export const demoXPostAddress = 'https://x.com/junopark_demo/status/1868000000000000001'

export function demoXPost(id: string, now: number): XPost | null {
  if (id !== '1868000000000000001') return null
  return {
    id,
    author: { name: 'Juno Park', handle: 'junopark_demo', picture: null, isVerified: true },
    text: 'We moved our docs search to hybrid ranking last month. Fewer “no results” pages, and the slow queries fall back on their own. Happy to share our settings.',
    created: now - 2 * 3_600_000,
    replies: 14,
    likes: 238,
    media: []
  }
}
