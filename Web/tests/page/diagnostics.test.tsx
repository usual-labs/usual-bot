// @vitest-environment jsdom
import './browser'
import { desk } from './desktopBridge'
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { beforeEach, describe, expect, it } from 'vitest'
import { ReportProblemHost } from '@/features/report/ReportProblemDialog'
import { crashLine, savedWords } from '@/features/settings/desktopDiagnostics'
import { AppProvider } from '@/model/react'
import { onWatch } from '@/model/watch/watch'
import { openPage, type Page } from './openPage'

const section = (title: string) => [...document.querySelectorAll('section')].find((candidate) => candidate.querySelector('h3')?.textContent === title)!
const crash = { id: 'crash-1', at: Date.UTC(2026, 11, 24, 10, 41), what: 'app' as const }

async function open(path: string): Promise<Page> {
  const page = await openPage(path)
  await desk.fire('diagnostics', desk.diagnostics)
  await page.settle(10)
  return page
}

beforeEach(() => {
  desk.did.length = 0
  desk.snapshot = null
  desk.diagnostics = { records: true, bytes: 3_400_000, oldest: Date.now() - 86_400_000 * 1.5, keepsCrashes: true, crashes: [], offer: null }
})

describe('Settings › General › Diagnostics', () => {
  it('says what’s saved, exports, and deletes once you confirm', async () => {
    desk.diagnostics = { ...desk.diagnostics, crashes: [crash] }
    const page = await open('/settings/general')
    const words = () => section('Diagnostics').textContent
    expect(words()).toContain('3.4 MB from the last 2 days')
    expect(words()).toContain('Kept for 7 days, 200 MB at most. Crash reports are kept 30 days, 5 at most.')
    await page.press(/^Share Crash on 24 Dec at/)
    expect(desk.did).toContainEqual(['shareCrash', 'crash-1'])
    await page.press('Export')
    await page.settle(10)
    expect(words()).toContain('Couldn’t make the zip. Try again.')
    await page.press('Delete')
    expect(page.text()).toContain('Delete Diagnostics?')
    expect(desk.did).not.toContainEqual(['deleteAll', undefined])
    await page.press(/^Delete$/)
    const confirm = [...document.querySelectorAll<HTMLButtonElement>('[role=alertdialog] button')].find((button) => button.textContent === 'Delete')
    confirm?.click()
    await page.settle(10)
    expect(desk.did).toContainEqual(['deleteAll', undefined])
    expect(words()).not.toContain('Crash on')
  })

  it('has words for what’s kept', () => {
    const now = Date.UTC(2026, 11, 27, 12)
    expect(savedWords(3_400_000, now - 3_600_000, now)).toBe('3.4 MB from today')
    expect(savedWords(12_000, now - 6.2 * 86_400_000, now)).toBe('12 KB from the last 7 days')
    expect(savedWords(0, null, now)).toBe('0 KB')
    expect(crashLine(crash.at, 'UTC')).toBe('Crash on 24 Dec at 10:41')
  })
})

describe('Help › Mark a Slow Moment', () => {
  it('writes a line while diagnostics record, and does nothing otherwise', async () => {
    const marks: string[] = []
    const stop = onWatch((line) => line.event === 'moment.marked' && marks.push(line.event))
    const page = await open('/')
    const press = () => page.key(window, 'm', { code: 'KeyM', ctrlKey: true, shiftKey: true })
    await press()
    expect(marks).toHaveLength(1)
    desk.diagnostics = { ...desk.diagnostics, records: false }
    await desk.fire('diagnostics', desk.diagnostics)
    await press()
    expect(marks).toHaveLength(1)
    stop()
  })
})

describe('after a crash', () => {
  it('offers the report once in the sidebar', async () => {
    desk.diagnostics = { ...desk.diagnostics, crashes: [crash], offer: crash }
    const page = await open('/')
    expect(page.text()).toContain('Usual Bot quit unexpectedly')
    // A press already on its way isn't an answer.
    expect(page.button('Share Report').disabled).toBe(true)
    await page.settle(520)
    await page.press('Share Report')
    await page.settle(10)
    expect(desk.did.map(([what]) => what).filter((what) => what.startsWith('shareCrash') || what === 'offered')).toEqual(['shareCrash', 'offered'])
    expect(page.text()).not.toContain('Usual Bot quit unexpectedly')
  })
})

describe('Report a Problem in Usual Bot Desktop', () => {
  it('pictures the window first, and shares it only when you include it', async () => {
    desk.snapshot = new Uint8Array([1, 2, 3])
    const page = await open('/settings/general')
    // The app mounts the form over everything, the connect screen too.
    const root = createRoot(document.body.appendChild(document.createElement('div')))
    await act(async () => root.render(<AppProvider app={page.app}><ReportProblemHost /></AppProvider>))
    await page.press('Report a Problem')
    await page.settle(20)
    expect(page.text()).toContain('It shows the window, chats included, with nothing taken out.')
    expect(page.text()).toContain('Mac15,6')
    const names = () => (desk.did.findLast(([what]) => what === 'shareAll')![1] as Array<{ name: string }>).map(({ name }) => name)
    await page.press('Share')
    expect(names()).toEqual(['Usual Bot problem report.txt'])
    expect(page.has('Save Screenshot')).toBe(false)
    const dialog = [...document.querySelectorAll('[role=dialog]')].at(-1)!
    dialog.querySelector<HTMLButtonElement>('[role=switch]')!.click()
    await page.settle()
    await page.press('Share')
    expect(names()).toEqual(['Usual Bot problem report.txt', 'Usual Bot window.png'])
    expect(page.has('Save Screenshot')).toBe(true)
    await act(async () => root.unmount())
  })
})
