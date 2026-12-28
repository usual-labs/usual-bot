/** Settings › General › Storage: the room Usual Bot takes on this iPhone, and what can go. */
import { useEffect, useState } from 'react'
import { describeError } from '@/gateway/errors'
import { fileSizeWords } from '@/lib/fileSize'
import { useModel } from '@/model/observable'
import { native } from '../../modules/trial-watch'
import { confirm, sayProblem } from '../kit/dialogs'
import { type Page, usePages } from '../kit/pages'
import { Group, PageScroll, Row } from '../kit/rows'
import { copies } from '../phone/copies'
import { diagnosticsPage } from './DiagnosticsPage'

export const storagePage: Page = { title: 'Storage', name: 'storage', render: () => <StoragePage /> }

function StoragePage() {
  useModel(copies)
  const { push } = usePages()
  const [isClearing, setClearing] = useState(false)
  const [log, setLog] = useState<number | null>(null)
  useEffect(() => void native?.files().then((files) => setLog(files.reduce((sum, { bytes }) => sum + bytes, 0))), [])
  const bytes = copies.bytes()

  const clear = async () => {
    if (!(await confirm({ title: 'Clear files and pictures?', message: 'They come from your gateway again when you open them, so you need to be connected.', action: 'Clear', destructive: true }))) return
    setClearing(true)
    try {
      await copies.clear()
    } catch (error) {
      sayProblem('Not everything was cleared', describeError(error))
    }
    setClearing(false)
  }
  return (
    <PageScroll>
      <Group footer="Copies of files you opened and pictures in your chats. Your messages, drafts and sign-ins stay.">
        <Row label="Files and Pictures" value={fileSizeWords(bytes)} />
        <Row label={isClearing ? 'Clearing…' : 'Clear'} symbol="trash" tone="danger" disabled={isClearing || bytes === 0} onPress={() => void clear()} />
      </Group>
      {log !== null && (
        <Group>
          <Row label="Diagnostics" value={fileSizeWords(log)} opens onPress={() => push(diagnosticsPage)} />
        </Group>
      )}
    </PageScroll>
  )
}
