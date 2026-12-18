/**
 * The server's link previews (server/linkPreview.ts), against a local page server: which addresses
 * it refuses, before connecting and on every redirect, its time and size limits, that it sends
 * nothing of ours, and the icon as a data URL. Names are pointed at the local server by `resolve`;
 * `allows` lets the tests reach it, as nothing else may.
 */
import { mkdtemp, rm } from 'node:fs/promises'
import { createServer, type IncomingHttpHeaders, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createApp } from '../../server/app'
import { decodeEntities, isPublicAddress, linkPreview, PreviewRefused, readPage } from '../../server/linkPreview'
import { StateStore } from '../../server/state'

const png = Buffer.from('89504e470d0a1a0a0000000d4948445200000001000000010806000000', 'hex')
let server: Server
let port = 0
const seen: { path: string; headers: IncomingHttpHeaders }[] = []

beforeAll(async () => {
  server = createServer((request, response) => {
    const path = request.url ?? '/'
    seen.push({ path, headers: request.headers })
    if (path === '/page') {
      response.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'set-cookie': 'session=1' })
      response.end('<html><head><title>Plain &amp; simple</title><meta property="og:title" content="Hybrid search, explained"><link rel="icon" href="/icon.png"></head><body>Hi</body></html>')
    } else if (path === '/icon.png') {
      response.writeHead(200, { 'content-type': 'image/png' })
      response.end(png)
    } else if (path === '/big-icon') {
      response.writeHead(200, { 'content-type': 'text/html' })
      response.end('<head><title>Big</title><link rel="icon" href="/huge.png"></head>')
    } else if (path === '/huge.png') {
      response.writeHead(200, { 'content-type': 'image/png' })
      response.end(Buffer.alloc(200_000, 1))
    } else if (path.startsWith('/hop/')) {
      const left = Number(path.slice('/hop/'.length))
      response.writeHead(302, { location: left > 0 ? `/hop/${left - 1}` : '/page', 'set-cookie': 'hop=1' })
      response.end()
    } else if (path === '/to-private') {
      response.writeHead(302, { location: `http://intranet.test:${port}/page` })
      response.end()
    } else if (path === '/endless') {
      response.writeHead(200, { 'content-type': 'text/html' })
      response.write('<html><head><title>Endless</title>')
      const timer = setInterval(() => response.write('x'.repeat(16_384)), 5)
      response.on('close', () => clearInterval(timer))
    } else if (path === '/slow') {
      // Never answers.
    } else {
      response.writeHead(404)
      response.end()
    }
  })
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  port = (server.address() as AddressInfo).port
})

afterAll(async () => {
  server.closeAllConnections()
  await new Promise((resolve) => server.close(resolve))
})

/** `public.test` is the local server, standing in for a public site; `intranet.test` is private. */
const options = {
  resolve: async (host: string) => [{ address: host === 'intranet.test' ? '10.1.2.3' : '127.0.0.1', family: 4 }],
  allows: (address: string) => address === '127.0.0.1'
}
const at = (path: string) => `http://public.test:${port}${path}`

describe('isPublicAddress', () => {
  it('refuses loopback, private, link-local, CGNAT and tailnet addresses', () => {
    for (const address of ['127.0.0.1', '10.0.0.8', '172.16.4.1', '192.168.1.1', '169.254.169.254', '100.64.0.1', '100.101.102.103', '0.0.0.0', '224.0.0.1', '255.255.255.255', '198.18.0.1']) {
      expect(isPublicAddress(address), address).toBe(false)
    }
    for (const address of ['::1', '::', 'fe80::1', 'fd7a:115c:a1e0::1', 'fc00::1', 'ff02::1', '::ffff:127.0.0.1', '::ffff:10.0.0.1', '64:ff9b::a00:1', '2002:a00:1::1', '2001:db8::1']) {
      expect(isPublicAddress(address), address).toBe(false)
    }
  })

  it('lets public addresses through', () => {
    for (const address of ['93.184.216.34', '1.1.1.1', '100.128.0.1', '2606:4700:4700::1111', '::ffff:93.184.216.34']) expect(isPublicAddress(address), address).toBe(true)
  })
})

describe('linkPreview', () => {
  it("reads the page's title and its icon as a data URL", async () => {
    const preview = await linkPreview(at('/page'), options)
    expect(preview.title).toBe('Hybrid search, explained')
    expect(preview.icon).toBe(`data:image/png;base64,${png.toString('base64')}`)
  })

  it('fetches only http and https, without a user name or password', async () => {
    await expect(linkPreview('file:///etc/passwd', options)).rejects.toBeInstanceOf(PreviewRefused)
    await expect(linkPreview('ftp://public.test/', options)).rejects.toBeInstanceOf(PreviewRefused)
    await expect(linkPreview(`http://me:secret@public.test:${port}/page`, options)).rejects.toBeInstanceOf(PreviewRefused)
  })

  it('refuses a private address by default, before connecting', async () => {
    const before = seen.length
    await expect(linkPreview(`http://127.0.0.1:${port}/page`)).rejects.toBeInstanceOf(PreviewRefused)
    await expect(linkPreview(at('/page'), { resolve: options.resolve })).rejects.toBeInstanceOf(PreviewRefused)
    await expect(linkPreview(`http://[::1]:${port}/page`)).rejects.toBeInstanceOf(PreviewRefused)
    expect(seen.length).toBe(before)
  })

  it('checks every redirect, and follows at most three', async () => {
    await expect(linkPreview(at('/to-private'), options)).rejects.toBeInstanceOf(PreviewRefused)
    expect((await linkPreview(at('/hop/2'), options)).title).toBe('Hybrid search, explained')
    await expect(linkPreview(at('/hop/3'), options)).rejects.toBeInstanceOf(PreviewRefused)
  })

  it('sends no cookies or credentials, not even ones a redirect set', async () => {
    seen.length = 0
    await linkPreview(at('/hop/0'), options)
    expect(seen.length).toBeGreaterThan(1)
    for (const request of seen) {
      expect(request.headers.cookie).toBeUndefined()
      expect(request.headers.authorization).toBeUndefined()
      expect(request.headers.referer).toBeUndefined()
    }
  })

  it('stops reading at the size limit', async () => {
    const preview = await linkPreview(at('/endless'), { ...options, maxPageBytes: 64 * 1024 })
    expect(preview.title).toBe('Endless')
  })

  it('gives up at the time limit', async () => {
    const started = Date.now()
    await expect(linkPreview(at('/slow'), { ...options, timeoutMs: 300 })).rejects.toThrow()
    expect(Date.now() - started).toBeLessThan(3_000)
  })

  it('leaves out an icon over the limit', async () => {
    const preview = await linkPreview(at('/big-icon'), options)
    expect(preview).toEqual({ title: 'Big', icon: null })
  })
})

describe('readPage', () => {
  it('takes the title, the icons in order and decodes entities', () => {
    const page = readPage('<head><base href="https://cdn.example.com/x/"><title> A &#x2014; B </title><link rel="icon" href="i.png"><link rel="apple-touch-icon" href="/t.png"></head>', new URL('https://example.com/a'))
    expect(page.title).toBe('A — B')
    expect(page.icons.map(String)).toEqual(['https://cdn.example.com/t.png', 'https://cdn.example.com/x/i.png', 'https://example.com/favicon.ico'])
    expect(decodeEntities('&lt;b&gt; &amp;amp; &#39;')).toBe("<b> &amp; '")
  })
})

describe('the route', () => {
  let dir: string
  beforeAll(async () => {
    dir = await mkdtemp(join(tmpdir(), 'usualbot-preview-'))
  })
  afterAll(() => rm(dir, { recursive: true, force: true }))

  it('is refused to other websites, as every /api route is', async () => {
    const { app } = createApp(new StateStore(dir))
    const response = await app.request('/api/link-preview?url=https%3A%2F%2Fexample.com%2F', { headers: { host: '127.0.0.1:8788', 'sec-fetch-site': 'cross-site', origin: 'https://evil.example.com' } })
    expect(response.status).toBe(403)
  })

  it('refuses a private address', async () => {
    const { app } = createApp(new StateStore(dir))
    const response = await app.request(`/api/link-preview?url=${encodeURIComponent('http://169.254.169.254/latest/meta-data')}`, { headers: { host: '127.0.0.1:8788', 'sec-fetch-site': 'same-origin' } })
    expect(response.status).toBe(400)
    expect(await response.json()).toMatchObject({ error: 'refused' })
  })
})
