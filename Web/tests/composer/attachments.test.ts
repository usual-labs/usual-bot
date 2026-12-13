/** Port of UsualUITests/PastedAttachmentsTests.swift for a browser's paste and drop (src/features/composer/attachments.ts). */
import { describe, expect, it } from 'vitest'
import { attachmentName, attachmentsFrom, carriesFiles, droppedFiles, pastedFiles, scannedName, tooLargeNote, type Transfer } from '@/features/composer/attachments'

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
    expect(droppedFiles(transfer([notes, folder, empty]))).toEqual([notes, empty])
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
