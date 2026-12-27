/**
 * Port of HermesKit/Stores/AppModel+Report.swift's `ReportRequest`: asks for the Report a Problem
 * form, from Settings › About or an error's Report link, which fills in its code. The form, mounted
 * once in the app, follows `reportRequests`. Usual Bot Desktop pictures its window first, before the
 * form covers what the report is about; a browser can't.
 */
import type { ErrorCode } from '@/model/report/errorCode'
import { desktop } from '@/lib/desktop'
import { Observable } from '@/model/observable'

class ReportRequests extends Observable {
  /** The request the form shows, or none while it's closed. */
  shown: { code: ErrorCode | null; screenshot: Uint8Array | null } | null = null

  open(code: ErrorCode | null = null, screenshot: Uint8Array | null = null) {
    this.shown = { code, screenshot }
    this.changed()
  }

  close() {
    if (this.shown === null) return
    this.shown = null
    this.changed()
  }
}

export const reportRequests = new ReportRequests()

export function reportProblem(code: ErrorCode | null = null) {
  if (!desktop?.snapshot) return reportRequests.open(code)
  // The picture is a moment's work; a window that can't give one mustn't hold the form up.
  const late = new Promise<null>((resolve) => setTimeout(() => resolve(null), 1_000))
  void Promise.race([desktop.snapshot().catch(() => null), late]).then((screenshot) => reportRequests.open(code, screenshot))
}
