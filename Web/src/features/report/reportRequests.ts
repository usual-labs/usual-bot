/**
 * Port of HermesKit/Stores/AppModel+Report.swift's `ReportRequest`: asks for the Report a Problem
 * form, from Settings › About or an error's Report link, which fills in its code. The form, mounted
 * once in the app, follows `reportRequests`. The web takes no screenshot (problemReport.ts).
 */
import type { ErrorCode } from '@/model/report/errorCode'
import { Observable } from '@/model/observable'

class ReportRequests extends Observable {
  /** The request the form shows, or none while it's closed. */
  shown: { code: ErrorCode | null } | null = null

  open(code: ErrorCode | null = null) {
    this.shown = { code }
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
  reportRequests.open(code)
}
