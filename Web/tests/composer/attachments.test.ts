/** Port of UsualUITests/PastedAttachmentsTests.swift for a browser's paste and drop (src/features/composer/attachments.ts). */
import { describe, expect, it } from 'vitest'
import { attachmentName, attachmentsFrom, carriesFiles, droppedFiles, pastedFiles, scannedName, takeIn, tooLargeNote, type Transfer } from '@/features/composer/attachments'
import { attachmentNotice } from '@/model/chat/attachmentNotice'

const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])

function transfer(files: File[], text: string | null = null): Transfer {
  const types = [...(files.length > 0 ? ['Files'] : []), ...(text === null ? [] : ['text/plain'])]
  return { files, types, getData: (format) => (format === 'text/plain' ? (text ?? '') : '') }
}

describe('pastedFiles', () => {
  it('attaches a screenshot', () => {
    const shot = new File([png], 'image.png', { type: 'image/png' })
    expect(pastedFiles(transfer([shot]))).toEqual([shot])
  })

  it('attaches files copied in Finder, not their names', () => {
    const report = new File(['%PDF'], 'report.pdf', { type: 'application/pdf' })
    expect(pastedFiles(transfer([report], 'report.pdf'))).toEqual([report])
    const photo = new File([png], 'beach.png', { type: 'image/png' })
    expect(pastedFiles(transfer([photo], '/Users/me/Desktop/beach.png'))).toEqual([photo])
  })

  it('pastes text as text even with a picture of it', () => {
    const picture = new File([png], 'image.png', { type: 'image/png' })
    expect(pastedFiles(transfer([picture], 'Q3 revenue'))).toBeNull()
  })

  it('leaves plain text to the field', () => {
    expect(pastedFiles(transfer([], 'https://hermes.example.com'))).toBeNull()
  })
})

describe('dropping', () => {
  it('lands only a drag that carries files', () => {
    expect(carriesFiles({ types: ['Files'] })).toBe(true)
    expect(carriesFiles({ types: ['text/plain', 'text/uri-list'] })).toBe(false)
    expect(carriesFiles(null)).toBe(false)
  })

  it('skips folders, which arrive as empty typeless entries', () => {
    const notes = new File(['hello'], 'notes.txt', { type: 'text/plain' })
    const folder = new File([], 'Reports', { type: '' })
    const empty = new File([], 'empty.md', { type: '' })
    expect(droppedFiles(transfer([notes, folder, empty]))).toEqual({ files: [notes, empty], folders: ['Reports'] })
  })

  it('goes by what the browser says is a folder, whatever its name', () => {
    const app = new File([], 'Usual Bot.app', { type: '' })
    const plain = new File([], 'LICENSE', { type: '' })
    const entry = (isDirectory: boolean) => ({ kind: 'file', webkitGetAsEntry: () => ({ isDirectory }) }) as unknown as DataTransferItem
    expect(droppedFiles({ ...transfer([app, plain]), items: [entry(true), entry(false)] })).toEqual({ files: [plain], folders: ['Usual Bot.app'] })
  })
})

describe('what a drop leaves out', () => {
  it('says which file, and why', async () => {
    const gone = new File(['x'], 'Screenshot.png', { type: 'image/png' })
    gone.arrayBuffer = () => Promise.reject(new DOMException('gone', 'NotFoundError'))
    const kept = new File(['hello'], 'notes.txt', { type: 'text/plain' })
    const one = await takeIn([gone, kept])
    expect(one.attachments.map((file) => file.name)).toEqual(['notes.txt'])
    expect(await one.attachments[0].data.text()).toBe('hello')
    expect(one.notice).toBe('“Screenshot.png” couldn’t be read, so it isn’t attached.')
    expect((await takeIn([], { folders: ['Reports'] })).notice).toBe('“Reports” is a folder, so it isn’t attached. Drop the files in it.')
    expect((await takeIn([gone], { folders: ['Reports'] })).notice).toBe('2 files aren’t attached: they couldn’t be read or are too big.')
    expect((await takeIn([kept])).notice).toBeNull()
  })

  it('doesn’t read a file over the limit, which a room sets lower', async () => {
    const large = new File(['x'], 'Screen Recording 2026-12-27 at 14.02.11.mov', { type: 'video/quicktime' })
    Object.defineProperty(large, 'size', { value: 60 * 1024 * 1024 })
    large.arrayBuffer = () => Promise.reject(new Error('read'))
    expect((await takeIn([large])).notice).toBe('“Screen Recording 202…-27 at 14.02.11.mov” is over the 50 MB limit, so it isn’t attached.')
    const picture = new File([new Uint8Array(20)], 'wall.png', { type: 'image/png' })
    expect((await takeIn([picture], { limit: 10 })).attachments).toEqual([])
    expect(attachmentNotice([{ name: 'wall.png', reason: { kind: 'tooLarge', limit: 15_000_000 } }])).toBe('“wall.png” is over the 15 MB limit, so it isn’t attached.')
  })
})

describe('naming', () => {
  it('names pasted images for their type, and keeps a photo’s own name', () => {
    expect(attachmentName(new File([png], 'image.png', { type: 'image/png' }), true)).toBe('Image.png')
    expect(attachmentName(new File([png], '', { type: 'image/jpeg' }), true)).toBe('Image.jpg')
    expect(attachmentName(new File([png], 'IMG_0042.jpeg', { type: 'image/jpeg' }), true)).toBe('IMG_0042.jpeg')
    expect(attachmentName(new File([png], 'image.png', { type: 'image/png' }))).toBe('image.png')
  })

  it('names a scanned page as a scan, keeping its picture type', () => {
    expect(scannedName('IMG_0042.JPG')).toBe('Scan.jpg')
    expect(scannedName('image.png')).toBe('Scan.png')
    expect(scannedName('photo')).toBe('Scan.jpg')
  })

  it('makes attachments ready to send, each with its own ID', async () => {
    const attachments = await attachmentsFrom([new File([png], 'image.png', { type: 'image/png' }), new File(['a,b'], 'data.csv', { type: 'text/csv' })], true)
    expect(attachments.map((attachment) => attachment.name)).toEqual(['Image.png', 'data.csv'])
    expect(new Set(attachments.map((attachment) => attachment.id)).size).toBe(2)
    expect(tooLargeNote(attachments[0])).toBeNull()
  })
})

describe('a picture of the screen', () => {
  it('is named for what you shared, numbered when the name is taken', async () => {
    const { snapshotName } = await import('@/features/composer/screenSnapshot')
    expect(snapshotName('window', [])).toBe('Window.png')
    expect(snapshotName('monitor', ['Screen.png'])).toBe('Screen 2.png')
    expect(snapshotName('browser', ['Browser tab.png', 'Browser tab 2.png'])).toBe('Browser tab 3.png')
    expect(snapshotName(undefined, [])).toBe('Screen.png')
  })
})
