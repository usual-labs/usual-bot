/** Ports of HermesKit's XPostTests. */
import { describe, expect, it, vi } from 'vitest'
import { demoXPost, demoXPostAddress, readXPost, xPostAddress, xPostAge, xPostByline, xPostId, xPostSpoken, XPostStore } from '@/model/chat/xPost'

/** A reply with a link and a photo, shaped as X's embed data answers (trimmed). */
const reply = {
  __typename: 'Tweet',
  favorite_count: 1204,
  conversation_count: 38,
  created_at: '2026-12-15T15:02:11.000Z',
  display_text_range: [14, 87],
  entities: {
    urls: [{ url: 'https://t.co/abc123', display_url: 'example.com/notes', expanded_url: 'https://example.com/notes' }],
    media: [{ url: 'https://t.co/pic999', display_url: 'pic.x.com/pic999' }]
  },
  id_str: '1868000000000000001',
  text: '@someone_else Is there no way to share these &amp; keep them apart? https://t.co/abc123 https://t.co/pic999',
  user: { name: 'Sample Person', screen_name: 'sampleperson', is_blue_verified: true, verified: false, profile_image_url_https: 'https://pbs.twimg.com/profile_images/1/abc_normal.jpg' },
  mediaDetails: [
    { type: 'photo', media_url_https: 'https://pbs.twimg.com/media/Photo1.jpg', original_info: { width: 1920, height: 1080 } },
    { type: 'video', media_url_https: 'https://pbs.twimg.com/ext_tw_video_thumb/2/pu/img/Still.jpg', original_info: { width: 720, height: 1280 } }
  ]
}

describe('posts on X', () => {
  it('finds the post in its addresses', () => {
    for (const address of [
      'https://x.com/sampleperson/status/1868000000000000001',
      'https://twitter.com/sampleperson/status/1868000000000000001?s=20',
      'https://www.x.com/sampleperson/status/1868000000000000001/photo/1',
      'https://mobile.twitter.com/sampleperson/statuses/1868000000000000001',
      'https://x.com/i/web/status/1868000000000000001'
    ])
      expect(xPostId(address), address).toBe('1868000000000000001')
    for (const address of ['https://x.com/sampleperson', 'https://x.com/sampleperson/status/', 'https://x.com/sampleperson/status/12ab', 'https://example.com/sampleperson/status/1868', 'https://x.com/a/b/c/status/1868', 'ftp://x.com/sampleperson/status/1868', 'x.com/a/status/1'])
      expect(xPostId(address), address).toBeNull()
  })

  it('reads a post as X shows it', () => {
    const post = readXPost(reply)!
    expect(post.author).toEqual({ name: 'Sample Person', handle: 'sampleperson', isVerified: true, picture: 'https://pbs.twimg.com/profile_images/1/abc_200x200.jpg' })
    // The leading @name and the photo's link left out, the link written out, `&amp;` read.
    expect(post.text).toBe('Is there no way to share these & keep them apart? example.com/notes')
    expect([post.replies, post.likes, post.created]).toEqual([38, 1204, 1_797_346_931_000])
    expect(post.media.map((media) => [media.url, media.isVideo])).toEqual([
      ['https://pbs.twimg.com/media/Photo1.jpg?name=medium', false],
      ['https://pbs.twimg.com/ext_tw_video_thumb/2/pu/img/Still.jpg?name=medium', true]
    ])
  })

  it('has none for a deleted or private post', () => {
    expect(readXPost({ __typename: 'TweetTombstone', tombstone: { text: { text: 'Gone' } } })).toBeNull()
    expect(readXPost({})).toBeNull()
    expect(readXPost('<html></html>')).toBeNull()
  })

  it('asks as the embed does', () => {
    const query = new URL(xPostAddress('440322224407314432', 'de')).searchParams
    expect([query.get('id'), query.get('lang')]).toEqual(['440322224407314432', 'de'])
    // The embed script's own token for this post is "12fb9qdo78ad"; X doesn't check its end.
    expect(query.get('token')).toMatch(/^12fb9qdo7/)
    expect(query.get('token')).not.toContain('0')
  })

  it('asks once and keeps what it read, and asks again for one X wouldn’t give', async () => {
    const ask = vi.fn(async (id: string): Promise<unknown> => (id === '1' ? Promise.reject(new Error('404')) : reply))
    const store = new XPostStore(ask)
    const [first, again] = await Promise.all([store.post('1868000000000000001'), store.post('1868000000000000001')])
    expect(first?.author.handle).toBe('sampleperson')
    expect(again).toBe(first)
    expect(store.kept('1868000000000000001')).toBe(first)
    expect(ask).toHaveBeenCalledTimes(1)
    expect(await store.post('1')).toBeNull()
    expect(await store.post('1')).toBeNull()
    expect(ask).toHaveBeenCalledTimes(3)
  })

  it('says how old it is, and reads aloud', () => {
    const now = new Date(2026, 11, 20, 12).getTime()
    expect(xPostAge(now - 5 * 60_000, now, 'en')).toBe('5m ago')
    expect(xPostAge(now - 2 * 3_600_000, now, 'en')).toBe('2h ago')
    expect(xPostAge(new Date(2026, 11, 3).getTime(), now, 'en')).toBe('Dec 3')
    expect(xPostAge(new Date(2006, 2, 21).getTime(), now, 'en')).toBe('Mar 21, 2006')
    const post = demoXPost(xPostId(demoXPostAddress)!, now)!
    expect(xPostByline(post, now, 'en')).toBe('@junopark_demo · 2h ago')
    expect(xPostSpoken(post, now, 'en')).toMatch(/^Post on X by Juno Park, @junopark_demo, 2h ago, We moved .* 14 replies, 238 likes$/)
  })
})
