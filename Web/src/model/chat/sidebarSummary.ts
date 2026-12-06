/**
 * Port of HermesKit/Chat/SidebarSummary.swift: the value. Working it out from a chat's transcript
 * (`SidebarSummary(state, forABot:)`) is the chat port's, in `ChatThread`.
 *
 * What the sidebar shows of a chat, worked out when the chat changes and kept apart from its state.
 * The sidebar reads every chat: reading their states redrew it, and worked out each chat's preview
 * again, whenever anything in any chat changed.
 */

export interface SidebarLine {
  text: string
  /** ms since 1970; `null` for a message not dated yet. */
  date: number | null
}

export interface SidebarSummary {
  /**
   * The newest message, yours or the Bot's, as one plain line; or, when the newest turn was for
   * another Bot, a line about that exchange (`isExchange`).
   */
  line: SidebarLine | null
  /** The roster's preview would be this Bot's reply to another Bot, so `line` replaces it. */
  isExchange: boolean
  isRunning: boolean
  /** A helper can outlive its turn (`delegate_task` in the background). */
  helperRunning: boolean
  /** Hidden prompts as the roster would preview them (`ThreadState.isHiddenPreview`). */
  hiddenPreviews: string[]
}

export const emptySummary: SidebarSummary = Object.freeze({
  line: null,
  isExchange: false,
  isRunning: false,
  helperRunning: false,
  hiddenPreviews: []
}) as SidebarSummary

export function sameSummary(a: SidebarSummary, b: SidebarSummary): boolean {
  return (
    a.isExchange === b.isExchange &&
    a.isRunning === b.isRunning &&
    a.helperRunning === b.helperRunning &&
    a.line?.text === b.line?.text &&
    a.line?.date === b.line?.date &&
    a.hiddenPreviews.length === b.hiddenPreviews.length &&
    a.hiddenPreviews.every((preview, index) => preview === b.hiddenPreviews[index])
  )
}

/** Whether the roster's preview of this chat is a hidden prompt. */
export function isHiddenPreview(summary: SidebarSummary, preview: string): boolean {
  return summary.hiddenPreviews.includes(preview)
}
