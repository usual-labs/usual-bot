/**
 * What an inline widget's `window.hermes.send(prompt)` resolves to, in the shape Hermes's desktop
 * app gives (`IntentAck` in `inline-preview-directive.tsx`), so a widget written for it works here.
 * `ok` means the gateway has the prompt, not that the Bot has answered.
 */

/** The desktop app's four reasons, the only values of `error`. */
export type WidgetFailure = 'invalid' | 'too_long' | 'throttled' | 'undelivered'

/** Why an `undelivered` prompt didn't go, which the desktop app doesn't say. */
export type WidgetReason =
  /** The page isn't connected to the gateway. */
  | 'offline'
  /** A reply is running and the gateway keeps no queue. */
  | 'busy'
  /** Widgets in rooms can't send. */
  | 'room'
  /** The gateway refused it. */
  | 'refused'
  /** Nobody tapped or pressed a key in the widget just before (`tapWindowMs`). */
  | 'needs_tap'

/** What the page's promise resolves to: `{ok, error?, reason?, message?, maxLength?, retryAfterMs?}`. */
export interface WidgetAck {
  ok: boolean
  error?: WidgetFailure
  reason?: WidgetReason
  /** A sentence a widget can show. */
  message?: string
  maxLength?: number
  retryAfterMs?: number
}

export const widgetSent: WidgetAck = { ok: true }

export function undelivered(reason: WidgetReason, message: string): WidgetAck {
  return { ok: false, error: 'undelivered', reason, message }
}

/** A sentence, not a payload. Longer is refused: a cut prompt reaches the Bot as nonsense while the widget thinks it went. */
export const widgetMaxLength = 500
/** Clicks are at human speed. */
export const widgetIntervalMs = 1000
/**
 * How long a tap or key press lets the widget send. Long enough for a click's handler to await
 * something first, short enough that a script can't save up a tap from a while ago. A page that
 * asks before sending ("Are you sure?") gets a tap of its own when you answer.
 */
export const tapWindowMs = 3000

/** You tapped or pressed a key in the page just before. */
export const tappedJustNow = (now: number, tappedAt: number | null): boolean => tappedAt !== null && now - tappedAt <= tapWindowMs

/**
 * The gate between a widget's page and the chat, as the desktop app's (`evaluateIntent`) and
 * stricter: an accepted prompt becomes a turn the Bot runs, paid for and unseen, so it needs a tap.
 * It's trimmed, never cut, comes at most once a second from one widget, and only just after you
 * tapped or pressed a key in that widget. Times are `performance.now()` ms. `tappedAt`: the newest
 * trusted pointer or key press in the widget's page. `spentTap`: the tap the widget's last accepted
 * prompt used, as each tap sends at most one. `lastAccepted`: when that prompt went through.
 */
export function evaluateWidgetIntent(
  body: unknown,
  now: number,
  tappedAt: number | null,
  spentTap: number | null,
  lastAccepted: number | null
): { prompt: string } | { refused: WidgetAck } {
  const prompt = typeof body === 'string' ? body.trim() : ''
  if (prompt === '') return { refused: { ok: false, error: 'invalid' } }
  if ([...prompt].length > widgetMaxLength) return { refused: { ok: false, error: 'too_long', maxLength: widgetMaxLength } }
  if (!tappedJustNow(now, tappedAt) || tappedAt === spentTap) {
    return { refused: undelivered('needs_tap', 'A widget can send only right after you tap it or press a key in it.') }
  }
  if (lastAccepted !== null && now - lastAccepted < widgetIntervalMs) {
    return { refused: { ok: false, error: 'throttled', retryAfterMs: Math.max(1, Math.ceil(widgetIntervalMs - (now - lastAccepted))) } }
  }
  return { prompt }
}
