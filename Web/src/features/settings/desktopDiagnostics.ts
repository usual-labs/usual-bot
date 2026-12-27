/**
 * Port of HermesKit/Diagnostics (`Diagnostics`, `CrashReports`) as Usual Bot Desktop's page sees it:
 * what the app records and keeps on this Mac (Desktop/src/watch/diagnosticsDesk.ts), for Settings,
 * the sidebar's crash card and Help's Mark a Slow Moment. In a browser there's nothing to follow.
 */
import type { DesktopBridge, DesktopDiagnostics as Kept } from '@shared/desktop'
import { desktop } from '@/lib/desktop'
import { Observable } from '@/model/observable'
import { watch } from '@/model/watch/watch'

export class DesktopDiagnostics extends Observable {
  state: Kept | null = null

  constructor(readonly bridge: DesktopBridge['diagnostics'] | null) {
    super()
    if (!bridge) return
    bridge.onChange((state) => this.show(state))
    this.refresh()
  }

  private readonly show = (state: Kept) => {
    this.state = state
    this.changed()
  }

  refresh() {
    void this.bridge?.read().then(this.show, () => undefined)
  }

  change(change: { records?: boolean; keepsCrashes?: boolean }) {
    void this.bridge?.change(change).then(this.show, () => undefined)
  }

  async deleteAll() {
    await this.bridge?.deleteAll().then(this.show, () => undefined)
  }

  /** You say this felt slow: a line with what was on screen. `false` while nothing records. */
  markSlowMoment(): boolean {
    if (!this.state?.records) return false
    watch('moment.marked', {
      page: location.pathname.split('/')[3] ?? location.pathname.split('/')[1] ?? null,
      sheets: document.querySelectorAll('[role=dialog]').length,
      typing: document.activeElement instanceof HTMLTextAreaElement
    })
    return true
  }
}

export const desktopDiagnostics = new DesktopDiagnostics(desktop?.diagnostics ?? null)

/** "3.4 MB from the last 2 days". */
export function savedWords(bytes: number, oldest: number | null, now = Date.now()): string {
  const size = bytes < 1_000_000 ? `${Math.max(bytes > 0 ? 1 : 0, Math.round(bytes / 1_000))} KB` : `${(bytes / 1_000_000).toFixed(1)} MB`
  if (oldest === null || bytes === 0) return size
  const days = Math.max(1, Math.ceil((now - oldest) / 86_400_000))
  return days === 1 ? `${size} from today` : `${size} from the last ${days} days`
}

/** "Crash on 24 Dec at 10:41". */
export function crashLine(at: number, timeZone?: string): string {
  const day = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', timeZone }).format(at)
  const time = new Intl.DateTimeFormat('en-GB', { hour: '2-digit', minute: '2-digit', hourCycle: 'h23', timeZone }).format(at)
  return `Crash on ${day} at ${time}`
}
