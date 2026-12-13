/**
 * Port of HermesKit/Stores/Demo+Sending.swift: more ways to send, already sent. A long paste in
 * Forge's chat. All made up.
 */
import { registerDemoFile } from '@/features/files/fileSource'
import { refLine } from '@/model/chat/attachment'
import type { HistoryMessage } from '@/model/chat/transcriptItem'

export const demoSending = {
  pastePath: '/home/hermes/.hermes/profiles/forge/attachments/pasted_content_20261207-221804_4f2a.txt'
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

registerDemoFile(demoSending.pastePath, async () => new Blob([pastedLog], { type: 'text/plain' }))
