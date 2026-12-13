/**
 * Port of HermesKit/Stores/Demo+Sending.swift: more ways to send, already sent. A long paste in
 * Forge's chat and a voice note in Tutor's. All made up. The Mac speaks the voice note with the
 * system voice; a browser's voice can't be recorded, so the web's plays the voice memo's chime.
 */
import { chime } from '@/demo/media'
import { registerDemoFile } from '@/features/files/fileSource'
import { refLine } from '@/model/chat/attachment'
import type { HistoryMessage } from '@/model/chat/transcriptItem'
import { voiceNoteMessage } from '@/model/chat/voiceNote'

export const demoSending = {
  pastePath: '/home/hermes/.hermes/profiles/forge/attachments/pasted_content_20261207-221804_4f2a.txt',
  voiceNotePath: '/home/hermes/.hermes/profiles/tutor/attachments/Voice note.m4a',
  voiceNoteWords: 'Ik wil graag een koffie met melk, alstublieft.'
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

registerDemoFile(demoSending.voiceNotePath, async () => new Blob([chime().slice().buffer], { type: 'audio/wav' }))
registerDemoFile(demoSending.pastePath, async () => new Blob([pastedLog], { type: 'text/plain' }))
