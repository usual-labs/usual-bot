/**
 * Port of UsualUITests/ChatPictureTests.swift and PictureZoomTests.swift: which pictures the viewer
 * steps through, and how its zoom moves (src/features/pictures/chatPictures.ts).
 */
import { describe, expect, it } from 'vitest'
import type { Content, TranscriptItem } from '@/model/chat/transcriptItem'
import { clickCloses, fullSize, isZoomed, movedZoom, pictureCaption, pictureIndex, picturesIn, pilePictures, spokenPicture, toggledZoom, zoomedTo, zoomRange } from '@/features/pictures/chatPictures'

const item = (id: number, content: Content, date: number | null = null): TranscriptItem => ({ id, content, rowId: null, reactions: [], date })

describe('a chat’s pictures', () => {
  it('are the ones you sent and the ones replies show or name, oldest first', () => {
    const items = [
      item(0, { kind: 'user', text: 'Does this read?\n@image:/home/hermes/shared/sketch.png' }),
      item(1, { kind: 'assistant', text: 'Here it is.\n\nMEDIA:/home/hermes/out/one.png\n\nMEDIA:/home/hermes/out/notes.pdf' }),
      item(2, { kind: 'assistant', text: 'Before: ![before](/home/hermes/out/two.jpg)\n\nAnd the next is at /home/hermes/out/three.webp.' }),
      item(3, { kind: 'assistant', text: 'Code is no picture: `/home/hermes/out/four.png`' })
    ]
    const pictures = picturesIn(items)
    expect(pictures.map((picture) => picture.path)).toEqual(['/home/hermes/shared/sketch.png', '/home/hermes/out/one.png', '/home/hermes/out/two.jpg', '/home/hermes/out/three.webp'])
    expect(pictures.map((picture) => picture.author?.kind)).toEqual(['you', 'agent', 'agent', 'agent'])
    expect(pictures.map((picture) => picture.itemId)).toEqual([0, 1, 2, 2])
    expect(pictures[1].name).toBe('one.png')
  })

  it('take in the pictures sent with a room’s messages, after what the message’s words name', () => {
    const file = (attachmentId: string, kind: 'image' | 'file') => ({ attachmentId, eventId: 'e', kind, name: `${attachmentId}.png`, size: 1, mime: 'image/png' })
    const items = [item(0, { kind: 'user', text: 'The hero' }), item(1, { kind: 'member', id: 'scribe', text: 'MEDIA:/home/hermes/out/one.png' } as Content)]
    const sent = new Map([
      [0, [file('hero', 'image'), file('list', 'file')]],
      [1, [file('draft', 'image')]]
    ])
    const pictures = picturesIn(items, () => ({ name: 'Scribe', profile: 'scribe' }), sent)
    expect(pictures.map((picture) => [picture.path, picture.name])).toEqual([
      ['room-file:hero', 'hero.png'],
      ['/home/hermes/out/one.png', 'one.png'],
      ['room-file:draft', 'draft.png']
    ])
    expect(pictures[2].author).toEqual({ kind: 'member', name: 'Scribe' })
    expect(pictureIndex(pictures, 'room-file:draft', null)).toBe(2)
  })

  it('count a picture a reply shows and names once', () => {
    const items = [item(0, { kind: 'assistant', text: 'MEDIA:/home/hermes/out/one.png\n\nSaved to /home/hermes/out/one.png.' })]
    expect(picturesIn(items).map((picture) => picture.path)).toEqual(['/home/hermes/out/one.png'])
  })

  it('in a room say which member sent them, and are read from its profile', () => {
    const items = [item(0, { kind: 'member', id: 'm1', text: 'MEDIA:/home/hermes/shot.png' })]
    const [picture] = picturesIn(items, () => ({ name: 'Forge', profile: 'forge' }))
    expect(picture.author).toEqual({ kind: 'member', name: 'Forge' })
    expect(picture.profile).toBe('forge')
    expect(pictureCaption(picture, 0, 1, 'Design Room')).toBe('1 of 1 · from Forge')
  })

  it('open at the newest of a file shown twice, and only in the profile it was opened from', () => {
    const items = [
      item(0, { kind: 'member', id: 'a', text: 'MEDIA:/tmp/shot.png' }),
      item(1, { kind: 'member', id: 'b', text: 'MEDIA:/tmp/shot.png' }),
      item(2, { kind: 'member', id: 'a', text: 'MEDIA:/tmp/other.png' })
    ]
    const pictures = picturesIn(items, (id) => ({ name: id, profile: id }))
    expect(pictureIndex(pictures, '/tmp/shot.png', 'a')).toBe(0)
    expect(pictureIndex(pictures, '/tmp/shot.png', 'b')).toBe(1)
    expect(pictureIndex(pictures, '/tmp/shot.png', null)).toBe(1)
    expect(pictureIndex(pictures, '/tmp/missing.png', null)).toBeNull()
  })

  it('are spoken with where they are, who sent them and when', () => {
    const now = new Date(2026, 11, 13, 12, 0).getTime()
    const yesterday = new Date(2026, 11, 12, 15, 0).getTime()
    const [picture] = picturesIn([item(0, { kind: 'user', text: 'Hi' }), item(1, { kind: 'assistant', text: 'MEDIA:/tmp/a.png' }, yesterday)])
    expect(spokenPicture(picture, 2, 12, 'Forge', now)).toBe('Picture 3 of 12, from Forge, Yesterday')
    expect(pictureCaption(picture, 2, 12, 'Forge', now)).toBe('3 of 12 · from Forge · Yesterday')
  })
})

describe('a pile', () => {
  it('steps through its own pictures, each with what the chat knows of it', () => {
    const chat = picturesIn([item(1, { kind: 'assistant', text: 'MEDIA:/tmp/a.png\nMEDIA:/tmp/b.png' }, 5), item(2, { kind: 'assistant', text: 'MEDIA:/tmp/c.png' })])
    const pile = pilePictures(chat, ['/tmp/b.png', '/tmp/new.png'], null)
    expect(pile.map((picture) => [picture.name, picture.itemId])).toEqual([['b.png', 1], ['new.png', null]])
  })
})

describe('a click in the viewer', () => {
  const beside = { beside: true, zoomed: false, moved: { x: 0, y: 0 }, pressedAt: 20, quietSince: 10 }
  it('closes it beside the picture', () => {
    expect(clickCloses(beside)).toBe(true)
    expect(clickCloses({ ...beside, beside: false })).toBe(false)
  })

  it('doesn’t while zoomed, after a drag, or when it brought the window forward', () => {
    expect(clickCloses({ ...beside, zoomed: true })).toBe(false)
    expect(clickCloses({ ...beside, moved: { x: 0, y: 9 } })).toBe(false)
    expect(clickCloses({ ...beside, pressedAt: 10 })).toBe(false)
  })
})

describe('zoom', () => {
  it('stays within its range, and is centred again at full size', () => {
    expect(zoomedTo(fullSize, 20).scale).toBe(zoomRange.max)
    expect(zoomedTo({ scale: 3, x: 40, y: -20 }, 0.5)).toEqual(fullSize)
  })

  it('keeps the same part in the middle as it zooms out, so a moved picture stays inside', () => {
    const zoomed = movedZoom({ scale: 5, x: 0, y: 0 }, 10_000, -10_000, 400, 300)
    expect(zoomed).toEqual({ scale: 5, x: 800, y: -600 })
    expect(zoomedTo(zoomed, 3)).toEqual({ scale: 3, x: 400, y: -300 })
  })

  it('toggles between full size and a double tap’s zoom', () => {
    const zoomed = toggledZoom(fullSize)
    expect(isZoomed(zoomed)).toBe(true)
    expect(toggledZoom(zoomed)).toEqual(fullSize)
  })

  it('doesn’t move a picture at full size', () => {
    expect(movedZoom(fullSize, 50, 50, 400, 300)).toEqual(fullSize)
  })
})
