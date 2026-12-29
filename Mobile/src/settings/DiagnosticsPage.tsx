/** Settings › General › Diagnostics: the app's own record of how it ran, and what it keeps about its crashes. */
import { useCallback, useEffect, useState } from 'react'
import { Share } from 'react-native'
import { fileSizeWords } from '@/lib/fileSize'
import { useModel } from '@/model/observable'
import { safeWords, watch } from '@/model/watch/watch'
import { type LogFile, native } from '../../modules/phone-log'
import { confirm } from '../kit/dialogs'
import type { Page } from '../kit/pages'
import { Group, Note, PageScroll, Row, Toggle } from '../kit/rows'
import { shareCrashReport } from '../list/CrashCard'
import { crashReports } from '../outside/crashReports'

export const diagnosticsPage: Page = { title: 'Diagnostics', name: 'diagnostics', render: () => <DiagnosticsPage /> }

const day = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short' })
const time = new Intl.DateTimeFormat('en-GB', { hour: '2-digit', minute: '2-digit' })

/** "3.4 MB from the last 2 days". A log is named after when it was started. */
export function savedWords(files: Array<Pick<LogFile, 'name' | 'bytes'>>, now = Date.now()): string {
  const size = fileSizeWords(files.reduce((sum, { bytes }) => sum + bytes, 0))
  const starts = files.flatMap(({ name }) => {
    const [, year, month, date, hour, minute] = /^(\d{4})-(\d\d)-(\d\d)-(\d\d)(\d\d)/.exec(name) ?? []
    return year ? [new Date(+year, +month! - 1, +date!, +hour!, +minute!).getTime()] : []
  })
  if (starts.length === 0) return size
  const days = Math.max(1, Math.ceil((now - Math.min(...starts)) / 86_400_000))
  return days === 1 ? `${size} from today` : `${size} from the last ${days} days`
}

function DiagnosticsPage() {
  const { keeps, kept } = useModel(crashReports)
  const [records, setRecords] = useState(() => native?.records?.() ?? false)
  const [files, setFiles] = useState<LogFile[]>([])
  const [isExporting, setExporting] = useState(false)
  const [problem, setProblem] = useState<string | null>(null)
  const count = useCallback(() => void native?.files().then(setFiles), [])
  useEffect(count, [count, records])
  const isSaved = files.some(({ bytes }) => bytes > 0)

  const share = async () => {
    setProblem(null)
    setExporting(true)
    try {
      await Share.share({ url: await native!.zip() })
    } catch (error) {
      watch('problem.export', { words: safeWords(error) })
      setProblem('Couldn’t make the zip. Try again.')
    } finally {
      setExporting(false)
    }
  }
  const remove = async () => {
    if (!(await confirm({ title: 'Delete Diagnostics?', message: 'This can’t be undone.', action: 'Delete', destructive: true }))) return
    crashReports.deleteAll()
    await native?.forget?.()
    count()
  }
  return (
    <PageScroll>
      <Group footer="Kept for 7 days, 200 MB at most. Crash reports are kept 30 days, 5 at most. Nothing leaves this iPhone unless you export it.">
        {native && (
          <Toggle
            label="Record diagnostics"
            detail="Saves timings, counts, how a run ended, what a freeze was doing, and what calls, dictation and the connection did. Never messages, names or keys."
            isOn={records}
            onChange={(on) => {
              native!.record(on)
              setRecords(on)
            }}
          />
        )}
        {records && <Note>When something feels slow, run Mark a Slow Moment from Shortcuts, Back Tap or the Action button.</Note>}
        {(isSaved || records) && <Row label="Saved" value={savedWords(files)} />}
        <Toggle label="Keep crash reports" detail="Saves a report on this iPhone when the app quits unexpectedly. Never messages, names or keys." isOn={keeps} onChange={(on) => crashReports.setKeeps(on)} />
        {kept.map((report) => (
          <Row key={report.id} label={`Crash on ${day.format(report.at)} at ${time.format(report.at)}`} value="Share" onPress={() => void shareCrashReport(report)} />
        ))}
        {isSaved && <Row label={isExporting ? 'Exporting…' : 'Export'} symbol="square.and.arrow.up" disabled={isExporting} onPress={() => void share()} />}
        {(isSaved || kept.length > 0) && <Row label="Delete" symbol="trash" tone="danger" disabled={isExporting} onPress={() => void remove()} />}
        {problem && <Note tone="danger">{problem}</Note>}
      </Group>
    </PageScroll>
  )
}
