/** After a crash: what's kept of iOS's report, and the one offer to share it. */
import '../src/phone/globals'
import { fireEvent, render, screen, waitFor } from '@testing-library/react-native'
import { File, Paths } from 'expo-file-system'
import { Share } from 'react-native'
import { CrashCard } from '../src/list/CrashCard'
import { crashReports, scrubbed } from '../src/outside/crashReports'

const said = (day: string) => ({
  timeStampBegin: `${day} 10:00:00 +0000`,
  timeStampEnd: `${day} 10:41:00 +0000`,
  hangDiagnostics: [{ secret: 'kept for the trial' }],
  crashDiagnostics: [
    {
      callStackTree: { callStackPerThread: true, callStacks: [{ threadAttributed: true, note: 'secret', callStackRootFrames: [{ binaryName: 'UsualBotTrial', address: 7, secret: 1, subFrames: [{ binaryName: 'UIKit', secret: 2 }] }] }] },
      diagnosticMetaData: { appVersion: '1.0', regionFormat: 'NL', pid: 4, signal: 11, terminationReason: 'at /private/var/x talking to hermes.example.com', exceptionReason: { exceptionName: 'NSRangeException', composedMessage: 'secret words' } }
    }
  ]
})
const today = new Date().toISOString().slice(0, 10)
const raw = (name: string, day = today) => new File(Paths.document, 'Log', `report-${name}.json`).write(JSON.stringify(said(day)))

afterEach(() => crashReports.deleteAll())

it('keeps only what’s safe of a report', async () => {
  raw('1')
  await crashReports.look()
  const { text } = crashReports.kept[0]!
  expect(text).not.toMatch(/secret|NL|pid|private|hermes\.example/)
  expect(JSON.parse(text)).toMatchObject({
    kind: 'Usual Bot crash report',
    diagnosticMetaData: { appVersion: '1.0', signal: 11, exceptionReason: { exceptionName: 'NSRangeException' }, terminationReason: 'at [removed] talking to [removed]' },
    callStackTree: { callStacks: [{ threadAttributed: true, callStackRootFrames: [{ binaryName: 'UsualBotTrial', address: 7, subFrames: [{ binaryName: 'UIKit' }] }] }] }
  })
  // What iOS said of freezes in the same report stays with the log.
  const log = JSON.parse(new File(Paths.document, 'Log', 'report-1.json').textSync()) as object
  expect(Object.keys(log)).not.toContain('crashDiagnostics')
  expect(Object.keys(log)).toContain('hangDiagnostics')
  expect(scrubbed('x'.repeat(201))).toBe('[removed]')
})

it('offers it once, and shares only when asked', async () => {
  const share = jest.spyOn(Share, 'share').mockResolvedValue({ action: 'sharedAction', activityType: undefined })
  raw('1')
  await crashReports.look()
  await render(<CrashCard />)
  expect(await screen.findByText('Usual Bot quit unexpectedly')).toBeTruthy()
  // A tap that was meant for something else does nothing.
  await fireEvent.press(screen.getByText('Share Report'))
  expect(share).not.toHaveBeenCalled()
  await waitFor(() => expect(screen.getByRole('button', { name: 'Share Report' })).toBeEnabled())
  await fireEvent.press(screen.getByText('Share Report'))
  await waitFor(() => expect(screen.queryByText('Usual Bot quit unexpectedly')).toBeNull())
  expect(share).toHaveBeenCalledWith({ url: expect.stringMatching(/Usual Bot crash report \d{4}-\d\d-\d\d \d\d\.\d\d\.json$/) })
  await crashReports.look()
  expect(crashReports.card).toBeNull()
})

it('keeps none when you turned it off, nor one from long ago', async () => {
  raw('old', '2026-01-02')
  await crashReports.look()
  expect(crashReports.kept).toEqual([])
  crashReports.setKeeps(false)
  raw('1')
  await crashReports.look()
  expect(crashReports.kept).toEqual([])
  crashReports.setKeeps(true)
})
