/** Export Chat: the chat as Hermes writes it out, as a file to share or keep. */
import { File, Paths } from 'expo-file-system'
import { useState } from 'react'
import { Share } from 'react-native'
import { announce } from '@/components/announce'
import { formatNotes, formatTitles, keepFormat, keptFormat, secretsNote } from '@/features/thread/exportWords'
import { describeError } from '@/gateway/errors'
import { chatExportFormats, exportChat, exportFileName, exportUnavailable } from '@/model/chat/chatExport'
import type { ChatThread } from '@/model/chat/ChatThread'
import type { Contact } from '@/model/contact'
import type { GatewayModel } from '@/model/gateway/GatewayModel'
import { useModel } from '@/model/observable'
import { safeWords, watch } from '@/model/watch/watch'
import { openSheet } from '../kit/pages'
import { Busy, Foot, Group, PageScroll, Row, Toggle } from '../kit/rows'

export function openExport(gateway: GatewayModel, contact: Contact, thread: ChatThread) {
  openSheet({ title: 'Export Chat', name: 'export', render: (close) => <ExportSheet gateway={gateway} contact={contact} thread={thread} close={close} /> })
}

function ExportSheet({ gateway, contact, thread, close }: { gateway: GatewayModel; contact: Contact; thread: ChatThread; close: () => void }) {
  useModel(thread)
  const [format, setFormat] = useState(keptFormat)
  // On for every export, unless you turn it off for this one: a chat can hold keys pasted into it.
  const [hidesSecrets, setHidesSecrets] = useState(true)
  const [isExporting, setExporting] = useState(false)
  const [problem, setProblem] = useState<string | null>(null)
  const unavailable = exportUnavailable(gateway, thread)

  const start = async () => {
    setProblem(null)
    setExporting(true)
    let file: File | null = null
    try {
      const done = await exportChat(gateway, thread, format, hidesSecrets)
      file = new File(Paths.cache, exportFileName(done.format, contact.name))
      file.write(done.content)
      announce('Chat exported')
      const { action } = await Share.share({ url: file.uri })
      watch('chat.exported', { format, hides_secrets: hidesSecrets, shared: action === Share.sharedAction })
      if (action === Share.sharedAction) close()
    } catch (error) {
      watch('problem.export', { format, words: safeWords(error) })
      setProblem(describeError(error))
    } finally {
      // The whole chat, maybe with its secrets: what you shared has its own copy.
      if (file?.exists) file.delete()
      setExporting(false)
    }
  }

  return (
    <PageScroll>
      <Group title="Format" footer={formatNotes[format]}>
        {chatExportFormats.map((option) => (
          <Row
            key={option}
            label={formatTitles[option]}
            isOn={option === format}
            onPress={() => {
              setFormat(option)
              keepFormat(option)
              setProblem(null)
            }}
          />
        ))}
      </Group>
      <Group footer={secretsNote(hidesSecrets)}>
        <Toggle label="Hide secrets" isOn={hidesSecrets} onChange={setHidesSecrets} />
      </Group>
      <Group>{isExporting ? <Busy label="Exporting…" /> : <Row label="Export" tone="accent" disabled={unavailable !== null} onPress={() => void start()} />}</Group>
      {problem !== null ? <Foot tone="danger">{problem}</Foot> : unavailable !== null ? <Foot>{unavailable}</Foot> : thread.state.isRunning && <Foot>{`${contact.name} is still replying. The file has what’s saved so far.`}</Foot>}
    </PageScroll>
  )
}
