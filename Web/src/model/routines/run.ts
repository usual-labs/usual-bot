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

export interface RoutineRun {
  id: string
  /** Milliseconds since 1970. */
  started: number
  status: RunStatus
  /** The first part of what it said, when the gateway sends one. */
  preview?: string
  /** A script-only run: there are no messages to open, only `preview`. */
  isScriptOnly: boolean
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
  if (id.startsWith('cron_output:') || row.source === 'cron_output') {
    // The title leads with the ledger's status: "FAILED · error", "COMPLETED · preview".
    const label = (str(row.title) ?? '').split(' · ')[0]?.toUpperCase() ?? ''
    return { id, started, status: label === 'FAILED' || label === 'ERROR' ? 'failed' : 'finished', preview, isScriptOnly: true }
  }
  let status: RunStatus
  if (row.ended_at === undefined || row.ended_at === null) {
    status = row.is_active === true || row.scheduler_owned === true ? 'running' : 'incomplete'
  } else {
    status = row.end_reason === 'cron_incomplete_no_output' ? 'incomplete' : 'finished'
  }
  return { id, started, status, preview, isScriptOnly: false }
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
  }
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
