/** The posts and pictures the server asks X for (server/xPosts.ts): a post's number, X's own picture hosts, and nothing else. */
import { Hono } from 'hono'
import { describe, expect, it, vi } from 'vitest'
import { xPicture, xPictureAddress, xPost } from '../../server/xPosts'

const app = (ask: typeof fetch) => new Hono().get('/posts/:id', (c) => xPost(c, ask)).get('/pictures', (c) => xPicture(c, ask))
const answering = (body: BodyInit, type: string, status = 200) => vi.fn(async () => new Response(body, { status, headers: { 'content-type': type } }))

describe('posts on X', () => {
  it('asks X for a post by its number only', async () => {
    const ask = answering('{"__typename":"Tweet"}', 'application/json')
    const answer = await app(ask).request('/posts/1868000000000000001?lang=de')
    expect(await answer.json()).toEqual({ __typename: 'Tweet' })
    expect(String(ask.mock.calls[0]?.at(0))).toMatch(/^https:\/\/cdn\.syndication\.twimg\.com\/tweet-result\?id=1868000000000000001&lang=de&token=/)
    expect((await app(ask).request('/posts/12ab')).status).toBe(400)
    expect(ask).toHaveBeenCalledTimes(1)
  })

  it('says there’s no post when X won’t show it', async () => {
    expect((await app(answering('', 'text/html', 404)).request('/posts/1')).status).toBe(404)
    expect((await app(answering('<html>', 'text/html')).request('/posts/1')).status).toBe(404)
    expect((await app(vi.fn(async () => Promise.reject(new Error('offline')))).request('/posts/1')).status).toBe(404)
  })

  it('fetches pictures from X’s picture hosts only', async () => {
    for (const address of ['https://pbs.twimg.com.example.com/a.jpg', 'http://pbs.twimg.com/a.jpg', 'https://pbs.twimg.com:8443/a.jpg', 'http://127.0.0.1:9119/api/status', 'file:///etc/hosts', '', undefined]) expect(xPictureAddress(address), String(address)).toBeNull()
    const ask = answering('jpeg', 'image/jpeg')
    const picture = await app(ask).request(`/pictures?url=${encodeURIComponent('https://pbs.twimg.com/media/Photo1.jpg?name=medium')}`)
    expect([picture.status, picture.headers.get('content-type')]).toEqual([200, 'image/jpeg'])
    expect((await app(answering('<svg/>', 'image/svg+xml')).request('/pictures?url=https%3A%2F%2Fpbs.twimg.com%2Fa.svg')).status).toBe(404)
  })
})
