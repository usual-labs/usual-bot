/** Port of UsualUI/QuickMessage/ScreenContext.swift's clips: what the ⌥Space panel added from the screen, how it's named, and how it goes in the message. */
import type { DesktopGrabKind } from '@shared/desktopTrials'

/** With ⌥⌘ in the panel, in menu order. */
export const grabKeys: Record<string, DesktopGrabKind> = { Digit1: 'window', Digit2: 'area', Digit3: 'text' }

export type Clip = { id: string; app: string | null } & ({ kind: 'text'; text: string } | { kind: 'picture'; data: Blob })

export const mostClips = 4
/** A long selection is cut here, so a whole page doesn't fill the message. */
export const mostClipText = 20_000

function pictureName(app: string | null, taken: string[]): string {
  const base = app ? `${app} window`.replace(/[/:\\]/g, '-') : 'Screen area'
  let name = `${base}.png`
  for (let number = 2; taken.includes(name); number++) name = `${base} ${number}.png`
  return name
}

/** Selected text is quoted above what you wrote; pictures go beside it. */
export function withClips(text: string, clips: Clip[]): { text: string; pictures: Array<{ name: string; data: Blob }> } {
  const quotes: string[] = []
  const pictures: Array<{ name: string; data: Blob }> = []
  for (const clip of clips) {
    if (clip.kind === 'picture') {
      pictures.push({ name: pictureName(clip.app, pictures.map(({ name }) => name)), data: clip.data })
      continue
    }
    const body = clip.text.replaceAll('\r\n', '\n').trim()
    if (body === '') continue
    const quoted = body.split('\n').map((line) => (line === '' ? '>' : `> ${line}`))
    quotes.push([clip.app ? `Selected in ${clip.app}:` : 'Selected text:', ...quoted].join('\n'))
  }
  return { text: [...quotes, text.trim()].filter(Boolean).join('\n\n'), pictures }
}

export const firstLine = (text: string) => text.split(/\r?\n/).find((line) => line.trim() !== '')?.trim() ?? ''

export function clipTitle(clip: Clip): string {
  if (clip.kind === 'text') return firstLine(clip.text)
  return clip.app ? `${clip.app} window` : 'Screen area'
}

export function clipSpoken(clip: Clip): string {
  if (clip.kind === 'picture') return clip.app ? `Picture of the ${clip.app} window` : 'Picture of a screen area'
  return clip.app ? `Text selected in ${clip.app}: ${firstLine(clip.text)}` : `Selected text: ${firstLine(clip.text)}`
}
