/**
 * Whether a newer Hermes is out and can be installed from here, where an update the app started has got to,
 * and the main Bot's model in words.
 */

/**
 * `GET /api/hermes/update/check`: whether a newer Hermes is out, and whether Hermes can update
 * itself in place (`can_apply`, git installs only; Docker, apt and managed installs update
 * elsewhere).
 */
export interface HermesUpdateCheck {
  currentVersion: string | null
  sourceVersion: string | null
  updateAvailable: boolean
  canApply: boolean
  /** A newer build stepping back to the release (`rollback_to`): never offered as an update. */
  rollbackTo: string | null
}

const text = (value: unknown): string | null => (typeof value === 'string' && value.trim() ? value : null)

export function parseUpdateCheck(body: unknown): HermesUpdateCheck {
  const value = body && typeof body === 'object' ? (body as Record<string, unknown>) : {}
  return {
    currentVersion: text(value.current_version),
    sourceVersion: text(value.source_version),
    updateAvailable: value.update_available === true,
    canApply: value.can_apply === true,
    rollbackTo: text(value.rollback_to)
  }
}

/** Worth a row: newer, and something the app can start. */
export function isOffered(check: HermesUpdateCheck): boolean {
  return check.updateAvailable && check.canApply && check.rollbackTo === null
}

/** Where an update the app started has got to. */
export type HermesUpdateProgress =
  | { kind: 'starting' }
  /** Hermes waits for running replies and routines to end before it changes anything. */
  | { kind: 'waiting'; count: number }
  | { kind: 'updating' }
  /** The gateway is down between the old Hermes and the new one. */
  | { kind: 'restarting' }
  | { kind: 'done'; version: string | null }
  | { kind: 'cancelled' }
  | { kind: 'failed'; message: string }

/** Still going, so the row shows progress rather than a button. */
export function updateIsRunning(progress: HermesUpdateProgress | null): boolean {
  return progress !== null && ['starting', 'waiting', 'updating', 'restarting'].includes(progress.kind)
}

/** Hermes takes Cancel only before it changes files; once the gateway is down it's too late. */
export function updateCanCancel(progress: HermesUpdateProgress | null): boolean {
  return progress !== null && ['starting', 'waiting', 'updating'].includes(progress.kind)
}

/** `/api/hermes/update/receipt`'s `summary`, the part the app reads. */
export interface UpdateReceipt {
  outcome?: string
  action_id?: string
  post_version?: string
}

/**
 * What one poll found: the newest receipt, which counts only when it names this run, and how much
 * work Hermes is waiting on.
 */
export function readProgress(receipt: UpdateReceipt | null | undefined, actionId: string, waitingOn: number | null): HermesUpdateProgress {
  if (receipt && receipt.action_id === actionId) {
    switch (receipt.outcome) {
      case 'success':
      case 'partial':
        return { kind: 'done', version: receipt.post_version ?? null }
      case 'failed':
      case 'interrupted':
        return { kind: 'failed', message: 'Hermes couldn’t update. It’s still on the version it had.' }
      case 'cancelled':
        return { kind: 'cancelled' }
    }
  }
  if (waitingOn !== null && waitingOn > 0) return { kind: 'waiting', count: waitingOn }
  return { kind: 'updating' }
}
