/**
 * Port of HermesKit/Stores/Demo+Sending.swift, and the marked-up screenshot in Demo+Pictures.swift:
 * more ways to send, already sent. A long paste and a marked-up picture in Forge's chat, and a voice
 * note in Tutor's. All made up. The Mac speaks the voice note with the system voice; a browser's
 * voice can't be recorded, so the web's plays the voice memo's chime. The Mac's Forge answers the
 * picture with three screenshots for its picture viewer; here it answers in words.
 */
import { chime } from '@/demo/media'
import { drawMarkup } from '@/features/composer/markupDrawing'
import { registerDemoFile } from '@/features/files/fileSource'
import { refLine } from '@/model/chat/attachment'
import { Markup } from '@/model/chat/markup'
import type { HistoryMessage } from '@/model/chat/transcriptItem'
import { voiceNoteMessage } from '@/model/chat/voiceNote'

export const demoSending = {
  pastePath: '/home/hermes/.hermes/profiles/forge/attachments/pasted_content_20261207-221804_4f2a.txt',
  voiceNotePath: '/home/hermes/.hermes/profiles/tutor/attachments/Voice note.m4a',
  voiceNoteWords: 'Ik wil graag een koffie met melk, alstublieft.',
  markedPath: '/home/hermes/shared/search-phone-marked.png'
}

/** Last night's build log, pasted: long enough to go as a file. */
const pastedLog = Array.from({ length: 46 }, (_, index) => {
  const line = index + 1
  if (line === 41) return 'error: No signing certificate "Apple Distribution" found (expired 2026-12-06)'
  if (line === 42) return 'error: Signing for "UsualBot" requires a development team.'
  if (line === 46) return '** ARCHIVE FAILED ** (exit 65)'
  return `[22:${String(line).padStart(2, '0')}:0${line % 10}] CompileSwift normal arm64 Sources/Feature${line}.swift`
}).join('\n')

/** You pasted the log and asked; Forge read it whole. */
export const pasteTurn: HistoryMessage[] = [
  { role: 'user', text: `Why did last night’s archive fail?\n\n${refLine({ kind: 'file', path: demoSending.pastePath })}`, reactions: [] },
  {
    role: 'assistant',
    text: 'Everything compiled; the archive failed at signing. The **Apple Distribution** certificate expired on 6 December (line 41). Renew it in your developer account, then run the nightly again.',
    reactions: []
  }
]

/** You said a sentence for Tutor to check; the Bot's speech-to-text wrote it down. */
export const voiceNoteTurn: HistoryMessage[] = [
  {
    role: 'user',
    text: `${voiceNoteMessage('Did I say this right?', demoSending.voiceNoteWords)}\n${refLine({ kind: 'file', path: demoSending.voiceNotePath })}`,
    reactions: []
  },
  {
    role: 'assistant',
    text: 'Very close! *Melk* was perfect. Say **alstublieft** as *al-stu-bleeft*, with the stress on *bleeft*, and it’s spot on.',
    reactions: []
  }
]

/** A screenshot you marked up for Forge, with a note on each pin. */
export const markupTurn: HistoryMessage[] = [
  {
    role: 'user',
    text: `The search page is off on a phone.\n\nNotes on search-phone-marked.png: 1: the Filter button is cut off; 2: the last result runs into the footer\n${refLine({ kind: 'image', path: demoSending.markedPath })}`,
    reactions: []
  },
  { role: 'tool', name: 'write_file', context: 'web/search/results.css', reactions: [] },
  { role: 'assistant', text: 'Fixed both: the filter row wraps on narrow screens, and the results leave room for the footer.', reactions: [] }
]

/** A phone's search page: the filter button runs off the edge and the last result into the footer, with two pins on them drawn as Mark Up draws them. */
async function markedPage(): Promise<Blob> {
  const canvas = document.createElement('canvas')
  canvas.width = 390
  canvas.height = 844
  const context = canvas.getContext('2d')
  if (!context) return new Blob()
  const box = (x: number, y: number, width: number, height: number, fill: string) => {
    context.fillStyle = fill
    context.beginPath()
    context.roundRect(x, y, width, height, 10)
    context.fill()
  }
  box(0, 0, 390, 844, '#f1f2f6')
  box(0, -10, 390, 74, '#3b4cca')
  box(20, 84, 250, 44, '#ffffff')
  box(284, 84, 140, 44, '#3b4cca')
  context.fillStyle = '#ffffff'
  context.font = '16px system-ui, sans-serif'
  context.fillText('Filter results', 300, 112)
  for (const y of [150, 250, 350, 450, 550, 650, 750]) {
    box(20, y, 350, 84, '#ffffff')
    box(36, y + 18, 220, 14, '#c9ccd6')
    box(36, y + 46, 290, 10, '#e1e3ea')
  }
  box(0, 790, 390, 64, '#2b2f3a')
  let markup = new Markup().pin({ x: 372 / 390, y: 106 / 844 }).markup
  markup = markup.pin({ x: 330 / 390, y: 800 / 844 }).markup
  drawMarkup(context, canvas.width, canvas.height, markup)
  return (await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/png'))) ?? new Blob()
}

registerDemoFile(demoSending.markedPath, markedPage)
registerDemoFile(demoSending.voiceNotePath, async () => new Blob([chime().slice().buffer], { type: 'audio/wav' }))
registerDemoFile(demoSending.pastePath, async () => new Blob([pastedLog], { type: 'text/plain' }))
