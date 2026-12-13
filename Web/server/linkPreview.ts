import { lookup as dnsLookup } from 'node:dns/promises'
import http, { type IncomingMessage } from 'node:http'
import https from 'node:https'
import { isIP, type LookupFunction } from 'node:net'
import { createBrotliDecompress, createGunzip, createInflate } from 'node:zlib'
import type { LinkPreviewInfo } from '../shared/linkPreview.js'

/**
 * A reply's link preview (UsualUI/Thread/LinkPreviews.swift), fetched by our server because the
 * page can't read other sites. Our server may sit inside a tailnet or a home network, beside the
 * gateway, so what it fetches is guarded as a public page only:
 *
 * - http and https, no user name or password in the address;
 * - every address a name resolves to must be public, checked as the socket connects (so a name
 *   can't resolve to a public address for the check and a private one for the fetch), and again on
 *   each redirect, at most three;
 * - a time limit for the whole preview and a size limit for each answer;
 * - no cookies, credentials or anything else of the browser's, and nothing kept that a page sets;
 * - the icon comes back as a small `data:` URL, so the page's Content-Security-Policy stays shut.
 */

export interface PreviewOptions {
  /** A name's addresses. Tests point names at a local server. */
  resolve?: (host: string) => Promise<{ address: string; family: number }[]>
  /** Whether an address may be connected to. Tests allow their local server. */
  allows?: (address: string) => boolean
  timeoutMs?: number
  maxPageBytes?: number
  maxIconBytes?: number
}

export class PreviewRefused extends Error {}

const defaults = { timeoutMs: 8_000, maxPageBytes: 512 * 1024, maxIconBytes: 64 * 1024 }
const maxRedirects = 3
const userAgent = 'Mozilla/5.0 (compatible; UsualBot-LinkPreview/1.0)'

// MARK: - Addresses

function ipv4Bytes(address: string): number[] | null {
  if (isIP(address) !== 4) return null
  return address.split('.').map(Number)
}

function ipv6Bytes(input: string): number[] | null {
  const address = input.replace(/^\[|\]$/g, '').replace(/%.*$/, '')
  if (isIP(address) !== 6) return null
  let text = address
  let tail: number[] = []
  // A dotted IPv4 address at the end takes the last two groups.
  const dotted = /(\d+\.\d+\.\d+\.\d+)$/.exec(text)
  if (dotted) {
    tail = ipv4Bytes(dotted[1]) ?? []
    text = text.slice(0, -dotted[1].length) + '0:0'
  }
  const [head, rest] = text.includes('::') ? text.split('::') : [text, null]
  const groups = (part: string) => (part === '' ? [] : part.split(':').map((group) => Number.parseInt(group, 16)))
  const front = groups(head)
  const back = rest === null ? [] : groups(rest)
  const all = rest === null ? front : [...front, ...Array(8 - front.length - back.length).fill(0), ...back]
  if (all.length !== 8 || all.some((group) => Number.isNaN(group))) return null
  const bytes = all.flatMap((group) => [group >> 8, group & 0xff])
  if (tail.length === 4) bytes.splice(12, 4, ...tail)
  return bytes
}

function inRange(bytes: readonly number[], base: readonly number[], prefix: number): boolean {
  for (let bit = 0; bit < prefix; bit++) {
    const byte = bit >> 3
    const mask = 0x80 >> (bit & 7)
    if ((bytes[byte] & mask) !== ((base[byte] ?? 0) & mask)) return false
  }
  return true
}

const privateV4: [number[], number][] = [
  [[0, 0, 0, 0], 8], // "this network"
  [[10, 0, 0, 0], 8],
  [[100, 64, 0, 0], 10], // CGNAT, and Tailscale's addresses
  [[127, 0, 0, 0], 8],
  [[169, 254, 0, 0], 16], // link-local, and cloud metadata
  [[172, 16, 0, 0], 12],
  [[192, 0, 0, 0], 24],
  [[192, 0, 2, 0], 24],
  [[192, 88, 99, 0], 24],
  [[192, 168, 0, 0], 16],
  [[198, 18, 0, 0], 15],
  [[198, 51, 100, 0], 24],
  [[203, 0, 113, 0], 24],
  [[224, 0, 0, 0], 4], // multicast
  [[240, 0, 0, 0], 4] // reserved, and broadcast
]

const privateV6: [number[], number][] = [
  [[0x01, 0x00], 64], // discard
  [[0x20, 0x01, 0x0d, 0xb8], 32], // documentation
  [[0x20, 0x01, 0x00, 0x00], 32], // Teredo
  [[0xfc], 7], // unique local, Tailscale's fd7a:115c:a1e0::/48 among them
  [[0xfe, 0x80], 10], // link-local
  [[0xfe, 0xc0], 10], // site-local
  [[0xff], 8] // multicast
]

/** Whether `address` is on the public internet: not loopback, private, link-local, CGNAT, a tailnet's, or otherwise special. */
export function isPublicAddress(address: string): boolean {
  const v4 = ipv4Bytes(address)
  if (v4) return !privateV4.some(([base, prefix]) => inRange(v4, base, prefix))
  const v6 = ipv6Bytes(address)
  if (!v6) return false
  const embedded = (at: number) => isPublicAddress(v6.slice(at, at + 4).join('.'))
  // IPv4-mapped (::ffff:a.b.c.d) and NAT64 (64:ff9b::a.b.c.d) reach the IPv4 address in them.
  if (inRange(v6, [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0xff, 0xff], 96) || inRange(v6, [0, 0x64, 0xff, 0x9b], 96)) return embedded(12)
  // 6to4 (2002:a.b.c.d::) too.
  if (inRange(v6, [0x20, 0x02], 16)) return embedded(2)
  // ::, ::1 and the old IPv4-compatible addresses.
  if (inRange(v6, [], 96)) return false
  return !privateV6.some(([base, prefix]) => inRange(v6, base, prefix))
}

/** An http or https address with nothing in it the server shouldn't send; throws `PreviewRefused` for any other. */
export function previewURL(input: string): URL {
  let url: URL
  try {
    url = new URL(input)
  } catch {
    throw new PreviewRefused('That isn’t a web address.')
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') throw new PreviewRefused('Only http and https pages have previews.')
  if (url.username || url.password) throw new PreviewRefused('An address with a user name or password has no preview.')
  url.hash = ''
  return url
}

const systemResolve = (host: string) => dnsLookup(host, { all: true, verbatim: true })

/** A `lookup` for the socket that refuses a name with any address that isn't allowed. */
function guardedLookup(resolve: NonNullable<PreviewOptions['resolve']>, allows: (address: string) => boolean): LookupFunction {
  return (hostname, options, callback) => {
    resolve(hostname).then(
      (addresses) => {
        if (addresses.length === 0 || addresses.some((each) => !allows(each.address))) {
          return callback(new PreviewRefused('That page is on a private network.'), '', 0)
        }
        if (options.all) return (callback as unknown as (error: null, addresses: { address: string; family: number }[]) => void)(null, addresses)
        callback(null, addresses[0].address, addresses[0].family)
      },
      (error: NodeJS.ErrnoException) => callback(error, '', 0)
    )
  }
}

// MARK: - Fetching

interface Fetched {
  url: URL
  contentType: string
  body: Buffer
}

/** One GET, nothing of ours sent; at most `maxBytes` of its answer, decompressed. */
function get(url: URL, options: Required<Pick<PreviewOptions, 'resolve' | 'allows'>>, signal: AbortSignal, maxBytes: number, accept: string): Promise<{ response: IncomingMessage; body: Buffer }> {
  const host = url.hostname.replace(/^\[|\]$/g, '')
  // A literal address never goes through `lookup`.
  if (isIP(host) && !options.allows(host)) return Promise.reject(new PreviewRefused('That page is on a private network.'))
  const client = url.protocol === 'https:' ? https : http
  return new Promise((resolve, reject) => {
    const request = client.request(
      url,
      {
        method: 'GET',
        agent: false,
        signal,
        lookup: guardedLookup(options.resolve, options.allows),
        headers: { 'user-agent': userAgent, accept, 'accept-encoding': 'gzip, deflate, br', 'accept-language': 'en' }
      },
      (response) => {
        const encoding = String(response.headers['content-encoding'] ?? '').toLowerCase()
        const stream =
          encoding === 'gzip' || encoding === 'x-gzip'
            ? response.pipe(createGunzip())
            : encoding === 'deflate'
              ? response.pipe(createInflate())
              : encoding === 'br'
                ? response.pipe(createBrotliDecompress())
                : response
        const chunks: Buffer[] = []
        let size = 0
        let done = false
        const finish = () => {
          if (done) return
          done = true
          response.destroy()
          resolve({ response, body: Buffer.concat(chunks).subarray(0, maxBytes) })
        }
        stream.on('data', (chunk: Buffer) => {
          chunks.push(chunk)
          size += chunk.length
          // Past the limit, what came is enough: a page's title is in its head.
          if (size >= maxBytes) finish()
        })
        const failed = (error: Error) => (size > 0 ? finish() : reject(error))
        stream.on('end', finish)
        stream.on('error', failed)
        if (stream !== response) response.on('error', failed)
      }
    )
    request.on('error', reject)
    request.end()
  })
}

/** `url`, following at most three redirects, each checked as the first. */
async function fetchFollowing(start: URL, options: Required<Pick<PreviewOptions, 'resolve' | 'allows'>>, signal: AbortSignal, maxBytes: number, accept: string): Promise<Fetched> {
  let url = start
  for (let hop = 0; ; hop++) {
    const { response, body } = await get(url, options, signal, maxBytes, accept)
    const status = response.statusCode ?? 0
    const location = response.headers.location
    if (status >= 300 && status < 400 && location) {
      if (hop >= maxRedirects) throw new PreviewRefused('That page redirects too many times.')
      url = previewURL(new URL(location, url).toString())
      continue
    }
    if (status < 200 || status >= 300) throw new Error(`The page answered ${status}.`)
    return { url, contentType: String(response.headers['content-type'] ?? '').toLowerCase(), body }
  }
}

// MARK: - Reading the page

const named: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', ndash: '–', mdash: '—', lsquo: '‘', rsquo: '’', ldquo: '“', rdquo: '”', hellip: '…', middot: '·', bull: '•', copy: '©', reg: '®', trade: '™' }

export function decodeEntities(text: string): string {
  return text.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (whole, name: string) => {
    if (name[0] === '#') {
      const code = name[1] === 'x' || name[1] === 'X' ? Number.parseInt(name.slice(2), 16) : Number.parseInt(name.slice(1), 10)
      return Number.isFinite(code) && code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : whole
    }
    return named[name.toLowerCase()] ?? whole
  })
}

function attributes(tag: string): Record<string, string> {
  const found: Record<string, string> = {}
  for (const match of tag.matchAll(/([\w:-]+)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'>]+))/g)) found[match[1].toLowerCase()] = match[2] ?? match[3] ?? match[4] ?? ''
  return found
}

function decode(body: Buffer, contentType: string): string {
  const declared = /charset=["']?([\w-]+)/i.exec(contentType)?.[1] ?? /<meta[^>]+charset=["']?([\w-]+)/i.exec(body.subarray(0, 2048).toString('latin1'))?.[1]
  try {
    return new TextDecoder(declared ?? 'utf-8').decode(body)
  } catch {
    return new TextDecoder('utf-8').decode(body)
  }
}

/** A page's title (its `og:title`, else its `<title>`) and the icons it names, best first. */
export function readPage(html: string, base: URL): { title: string | null; icons: URL[] } {
  const end = html.search(/<\/head>/i)
  const head = end >= 0 ? html.slice(0, end) : html
  let title: string | null = null
  let baseURL = base
  const icons: { url: URL; rank: number }[] = []
  const baseTag = /<base\b[^>]*>/i.exec(head)
  if (baseTag) {
    const href = attributes(baseTag[0]).href
    try {
      if (href) baseURL = new URL(href, base)
    } catch {
      // A broken base: the page's own address stands.
    }
  }
  for (const tag of head.match(/<meta\b[^>]*>/gi) ?? []) {
    const meta = attributes(tag)
    const key = (meta.property ?? meta.name ?? '').toLowerCase()
    if ((key === 'og:title' || key === 'twitter:title') && meta.content?.trim() && title === null) title = meta.content
  }
  title ??= /<title\b[^>]*>([\s\S]*?)<\/title>/i.exec(head)?.[1] ?? null
  for (const tag of head.match(/<link\b[^>]*>/gi) ?? []) {
    const link = attributes(tag)
    const rel = (link.rel ?? '').toLowerCase().split(/\s+/)
    if (!rel.some((each) => each === 'icon' || each.startsWith('apple-touch-icon')) || !link.href) continue
    try {
      const url = new URL(decodeEntities(link.href), baseURL)
      if (url.protocol !== 'http:' && url.protocol !== 'https:') continue
      // A square icon a phone would show first, then a plain icon.
      icons.push({ url, rank: rel.some((each) => each.startsWith('apple-touch-icon')) ? 0 : 1 })
    } catch {
      continue
    }
  }
  icons.sort((a, b) => a.rank - b.rank)
  const cleaned = title === null ? null : decodeEntities(title).replace(/\s+/g, ' ').trim().slice(0, 300)
  return { title: cleaned || null, icons: [...icons.map((icon) => icon.url), new URL('/favicon.ico', base)] }
}

const imageTypes = ['image/png', 'image/jpeg', 'image/gif', 'image/webp', 'image/avif', 'image/x-icon', 'image/vnd.microsoft.icon', 'image/svg+xml']

/** What an image is, from its header or, failing that, its first bytes. */
function imageType(contentType: string, body: Buffer): string | null {
  const declared = contentType.split(';')[0].trim()
  if (imageTypes.includes(declared)) return declared
  if (body.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return 'image/png'
  if (body[0] === 0xff && body[1] === 0xd8 && body[2] === 0xff) return 'image/jpeg'
  if (body.subarray(0, 4).toString('latin1') === 'GIF8') return 'image/gif'
  if (body.subarray(0, 4).toString('latin1') === 'RIFF' && body.subarray(8, 12).toString('latin1') === 'WEBP') return 'image/webp'
  if (body[0] === 0 && body[1] === 0 && body[2] === 1 && body[3] === 0) return 'image/x-icon'
  return null
}

// MARK: - The preview

/** The preview of `input`, or a throw: `PreviewRefused` for an address it won't fetch, any other error for a page it couldn't read. */
export async function linkPreview(input: string, options: PreviewOptions = {}): Promise<LinkPreviewInfo> {
  const settings = {
    resolve: options.resolve ?? systemResolve,
    allows: options.allows ?? isPublicAddress
  }
  const timeoutMs = options.timeoutMs ?? defaults.timeoutMs
  const url = previewURL(input)
  const signal = AbortSignal.timeout(timeoutMs)
  const page = await fetchFollowing(url, settings, signal, options.maxPageBytes ?? defaults.maxPageBytes, 'text/html,application/xhtml+xml;q=0.9,*/*;q=0.1')
  if (!/html|xml/.test(page.contentType)) return { title: null, icon: null }
  const { title, icons } = readPage(decode(page.body, page.contentType), page.url)
  const maxIcon = options.maxIconBytes ?? defaults.maxIconBytes
  // Two tries at most, within what's left of the time.
  for (const icon of icons.slice(0, 2)) {
    if (signal.aborted) break
    try {
      // One byte over the limit says it's too big.
      const fetched = await fetchFollowing(icon, settings, signal, maxIcon + 1, 'image/*')
      const type = imageType(fetched.contentType, fetched.body)
      if (!type || fetched.body.length === 0 || fetched.body.length > maxIcon) continue
      return { title, icon: `data:${type};base64,${fetched.body.toString('base64')}` }
    } catch {
      continue
    }
  }
  return { title, icon: null }
}

/** Previews already made, for every browser on this server: a page's title doesn't change by the minute. */
const kept = new Map<string, { info: LinkPreviewInfo; at: number }>()
const keptFor = 10 * 60_000
let running = 0
const waiting: (() => void)[] = []

/** `linkPreview`, a few at a time, and remembered for a while. */
export async function sharedLinkPreview(input: string): Promise<LinkPreviewInfo> {
  const known = kept.get(input)
  if (known && Date.now() - known.at < keptFor) return known.info
  // Six at a time, so a chat full of links can't make this server a crawler.
  if (running >= 6) await new Promise<void>((resolve) => waiting.push(resolve))
  running += 1
  try {
    const info = await linkPreview(input)
    if (kept.size >= 300) kept.delete(kept.keys().next().value!)
    kept.set(input, { info, at: Date.now() })
    return info
  } finally {
    running -= 1
    waiting.shift()?.()
  }
}
