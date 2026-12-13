import { describe, expect, it } from 'vitest'
import { Markup, markedName, pictureNotesMessage } from '@/model/chat/markup'

const picture = (name: string, notes?: string[]) => ({ id: name, name, data: new Blob(['x']), notes })

describe('marking up a picture', () => {
  it('draws, pins and takes back the last mark', () => {
    let markup = new Markup().draw([
      { x: -0.2, y: 0.5 },
      { x: 0.4, y: 1.3 }
    ])
    expect(markup.strokes[0]).toEqual([
      { x: 0, y: 0.5 },
      { x: 0.4, y: 1 }
    ])
    const dropped = markup.pin({ x: 0.5, y: 0.5 })
    markup = dropped.markup.setNote(dropped.id, 'cut off')
    expect(markup.notes).toEqual(['cut off'])
    markup = markup.draw([{ x: 0.1, y: 0.1 }])
    markup = markup.undo()
    expect(markup.strokes).toHaveLength(1)
    expect(markup.pins).toHaveLength(1)
    markup = markup.undo()
    expect(markup.pins).toHaveLength(0)
    expect(markup.undo().undo().isEmpty).toBe(true)
    expect(new Markup().canUndo).toBe(false)
  })

  it('keeps a PNG as PNG and makes anything else JPEG', () => {
    expect(markedName('screen.PNG')).toEqual({ name: 'screen.png', png: true })
    expect(markedName('IMG_0042.heic')).toEqual({ name: 'IMG_0042.jpg', png: false })
    expect(markedName('')).toEqual({ name: 'Picture.jpg', png: false })
  })

  it('sends each picture’s notes as a line after your words', () => {
    const files = [picture('screen.png', ['this button is cut off', '', 'the logo\nis blurry']), picture('other.jpg'), picture('notes.txt', [])]
    expect(pictureNotesMessage('The page is off.', files)).toBe('The page is off.\n\nNotes on screen.png: 1: this button is cut off; 3: the logo is blurry')
    expect(pictureNotesMessage('', files)).toBe('Notes on screen.png: 1: this button is cut off; 3: the logo is blurry')
    expect(pictureNotesMessage('Hi', [picture('a.png', ['  '])])).toBe('Hi')
  })
})
