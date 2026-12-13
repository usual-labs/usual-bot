/**
 * Port of HermesKit/Routines/RoutineRun.swift.
 *
 * One time a routine ran, from `/api/cron/jobs/{id}/runs`. An agent run is a stored session whose
 * messages can be read. A script-only run left an output file, and the gateway sends only a short
 * preview of it.
 */
import { isObject, nonBlank, str } from '@/model/routines/routine'

export type RunStatus =
  | 'running'
  | 'finished'
  /** Stopped without a final reply from the Bot. */
  | 'incomplete'
  | 'failed'
  /** Never started: Hermes's check before a run stopped it. */
  | 'didNotRun'
  /** Stopped while it ran, with Stop or by deleting the routine. */
  | 'cancelled'
  /** Its time passed while the gateway was off, and it was skipped. */
  | 'missed'

export interface RoutineRun {
  id: string
  /** Milliseconds since 1970. */
  started: number
  status: RunStatus
  /** The first part of what it said, when the gateway sends one. */
  preview?: string
  /** A script-only run: there are no messages to open, only `preview`. */
  isScriptOnly: boolean
  /** Why it failed, never started or was stopped, in the gateway's words. */
  reason?: string
  /** When it ended, in ms; absent while it runs, and for a script-only run, whose row has only its start. */
  ended?: number
}

/** How long it took in ms, once it has ended. */
export function runDuration(run: RoutineRun): number | null {
  if (run.ended === undefined || run.ended < run.started || run.isScriptOnly) return null
  return run.ended - run.started
}

/** Reads one row. Session rows and `cron_output` rows share the session list's shape. */
export function parseRun(row: unknown): RoutineRun | null {
  if (!isObject(row)) return null
  const id = str(row.id)
  const started = typeof row.started_at === 'number' ? row.started_at * 1000 : undefined
  if (id === undefined || started === undefined) return null
  // An agent run's session preview is its first message, which is Hermes's own cron instructions
  // ("[IMPORTANT: You are running as a scheduled cron job…"), not what it said.
  const text = nonBlank(row.preview)
  const preview = text?.startsWith('[IMPORTANT:') ? undefined : text
  // A ledger status leads the title where the gateway knows one: "FAILED · error", "CANCELLED ·
  // cancelled on request (Stop)", "MISSED · missed ×3 (…)" (Hermes 0.22.6 on).
  const parts = (str(row.title) ?? '').split(' · ')
  const label = parts[0]?.toUpperCase() ?? ''
  const said = parts.length > 1 ? nonBlank(parts.slice(1).join(' · ')) : undefined
  if (id.startsWith('cron_output:') || row.source === 'cron_output') {
    const status: RunStatus = label === 'FAILED' || label === 'ERROR' ? 'failed' : label === 'CANCELLED' ? 'cancelled' : label === 'MISSED' ? 'missed' : 'finished'
    return { id, started, status, preview, isScriptOnly: true, ...(status === 'finished' || said === undefined ? {} : { reason: said }) }
  }
  const ended = typeof row.ended_at === 'number' ? row.ended_at * 1000 : undefined
  const end = ended === undefined ? {} : { ended }
  if (label === 'CANCELLED') return { id, started, status: 'cancelled', preview, isScriptOnly: false, ...(said === undefined ? {} : { reason: said }), ...end }
  let status: RunStatus
  if (row.ended_at === undefined || row.ended_at === null) {
    // `is_active` only means something happened in the last five minutes; `scheduler_owned`, where
    // the gateway sends it, is whether the run still holds its claim. A run Hermes refused before
    // asking the Bot anything never ends its session.
    const live = typeof row.scheduler_owned === 'boolean' ? row.scheduler_owned : row.is_active === true
    status = live ? 'running' : row.message_count === 0 ? 'didNotRun' : 'incomplete'
  } else {
    status = row.end_reason === 'cron_incomplete_no_output' ? 'incomplete' : 'finished'
  }
  return { id, started, status, preview, isScriptOnly: false, ...end }
}

export function runStatusWords(status: RunStatus): string {
  switch (status) {
    case 'running':
      return 'Running'
    case 'finished':
      return 'Finished'
    case 'incomplete':
      return 'Stopped early'
    case 'failed':
      return 'Failed'
    case 'didNotRun':
      return 'Didn’t run'
    case 'cancelled':
      return 'Stopped'
    case 'missed':
      return 'Missed'
  }
}

/** Something to look at: it failed, or it never started. */
export function runWentWrong(run: RoutineRun): boolean {
  return run.status === 'failed' || run.status === 'didNotRun'
}

/** A message of a past run, as the run's page shows it. */
export interface RunMessage {
  role: string
  text?: string
  /** A tool's name, for a tool's result. */
  toolName?: string
  /** Milliseconds since 1970. */
  timestamp?: number
  displayKind?: string
}

/**
 * A stored message from `/api/sessions/{id}/messages`: the database row, not `session.resume`'s
 * projection, so the text is `content` and a tool's name is `tool_name`.
 */
export function parseStoredMessage(row: unknown): RunMessage | null {
  if (!isObject(row)) return null
  const role = str(row.role)
  if (role === undefined || row.display_kind === 'hidden') return null
  return {
    role,
    text: str(row.display_content) ?? str(row.content),
    toolName: str(row.tool_name),
    timestamp: typeof row.timestamp === 'number' ? row.timestamp * 1000 : undefined,
    displayKind: str(row.display_kind)
  }
}
