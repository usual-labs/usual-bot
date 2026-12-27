/**
 * Port of `Markup` in UsualUI/Pictures/Markup.swift and HermesKit/Chat/PictureNotes.swift.
 *
 * Lines drawn over a picture and numbered pins with a note each. Points run from 0 to 1 across the
 * picture, so marks land in the same place at any size. Each change makes a new `Markup`, so a
 * view can hold one in its state.
 */
import { uuid } from '@/gateway/json'
import type { Attachment } from '@/model/chat/attachment'

export interface MarkPoint {
  x: number
  y: number
}

export interface MarkPin {
  id: string
  point: MarkPoint
  note: string
}

type Mark = 'stroke' | 'pin'

const clamped = (point: MarkPoint): MarkPoint => ({ x: Math.min(Math.max(point.x, 0), 1), y: Math.min(Math.max(point.y, 0), 1) })

export class Markup {
  constructor(
    readonly strokes: readonly (readonly MarkPoint[])[] = [],
    /** Numbered from 1, in the order they were dropped. */
    readonly pins: readonly MarkPin[] = [],
    /** What was added, newest last, for Undo. */
    private readonly marks: readonly Mark[] = []
  ) {}

  get isEmpty(): boolean {
    return this.strokes.length === 0 && this.pins.length === 0
  }

  get canUndo(): boolean {
    return this.marks.length > 0
  }

  /** Each pin's note, in pin order: what goes with the picture as text. */
  get notes(): string[] {
    return this.pins.map((pin) => pin.note)
  }

  draw(points: readonly MarkPoint[]): Markup {
    if (points.length === 0) return this
    return new Markup([...this.strokes, points.map(clamped)], this.pins, [...this.marks, 'stroke'])
  }

  /** Drops a pin, with its ID, to write its note. */
  pin(point: MarkPoint): { markup: Markup; id: string } {
    const pin: MarkPin = { id: uuid(), point: clamped(point), note: '' }
    return { markup: new Markup(this.strokes, [...this.pins, pin], [...this.marks, 'pin']), id: pin.id }
  }

  setNote(id: string, note: string): Markup {
    if (!this.pins.some((pin) => pin.id === id)) return this
    return new Markup(
      this.strokes,
      this.pins.map((pin) => (pin.id === id ? { ...pin, note } : pin)),
      this.marks
    )
  }

  /** Takes back the last line or pin. */
  undo(): Markup {
    const last = this.marks[this.marks.length - 1]
    if (!last) return this
    const marks = this.marks.slice(0, -1)
    return last === 'stroke' ? new Markup(this.strokes.slice(0, -1), this.pins, marks) : new Markup(this.strokes, this.pins.slice(0, -1), marks)
  }
}

/** "Picture with 2 pins: 1, the button is cut off. 2, no note yet." */
export function spokenPicture(markup: Markup): string {
  if (markup.pins.length === 0) return markup.strokes.length === 0 ? 'Picture, not marked yet' : 'Picture with drawing'
  const pins = markup.pins.map((pin, index) => `${index + 1}, ${pin.note === '' ? 'no note yet' : pin.note}`)
  return `Picture with ${markup.pins.length === 1 ? '1 pin' : `${markup.pins.length} pins`}: ${pins.join('. ')}`
}

/** A marked-up picture's name: its own, as PNG when it was one and JPEG otherwise. */
export function markedName(name: string): { name: string; png: boolean } {
  const dot = name.lastIndexOf('.')
  const png = dot > 0 && name.slice(dot + 1).toLowerCase() === 'png'
  const base = dot > 0 ? name.slice(0, dot) : name
  return { name: (base === '' ? 'Picture' : base) + (png ? '.png' : '.jpg'), png }
}

/** One line for a marked-up picture's notes: "Notes on screen.png: 1: this button is cut off; 2: the logo is blurry". A pin left without a note keeps its number and isn't listed. */
function notesLine(attachment: Attachment): string | null {
  const notes = (attachment.notes ?? []).flatMap((note, index) => {
    // One line a picture: a note typed over several lines joins up.
    const words = note
      .split(/\r\n|\r|\n/)
      .join(' ')
      .trim()
    return words === '' ? [] : [`${index + 1}: ${words}`]
  })
  return notes.length === 0 ? null : `Notes on ${attachment.name}: ${notes.join('; ')}`
}

/** `text`, then a line for each marked-up picture: the Bot sees the numbered pins, and reads what each one means here. */
export function pictureNotesMessage(text: string, attachments: readonly Attachment[]): string {
  const lines = attachments.map(notesLine).filter((line): line is string => line !== null)
  if (lines.length === 0) return text
  return (text.trim() === '' ? lines : [text, ...lines]).join('\n\n')
}
