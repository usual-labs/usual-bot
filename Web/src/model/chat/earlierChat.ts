/**
 * Port of HermesKit/Chat/EarlierChat.swift: a Bot Chat you started over from. Hermes keeps it,
 * archived and without its "Bot Chat" name, so only its ID finds it again: this browser keeps that
 * ID, with when it ended and how it ended, to list it in the Bot's profile and read it back.
 */
import type { TranscriptItem } from '@/model/chat/transcriptItem'

export interface EarlierChat {
  /** The stored session's ID. */
  id: string
  /** When the next chat started, ms since 1970. */
  endedAt: number
  /** When its first message was written, when this browser knew. */
  startedAt: number | null
  /** Its last message, as the sidebar showed it. */
  preview: string | null
}

/** An earlier chat's messages, read without attaching to it. */
export interface EarlierTranscript {
  items: readonly TranscriptItem[]
  /** The gateway sends a chat's newest messages only, up to `earlierPageLimit`; older ones aren't shown. */
  isCut: boolean
}

/** The most `GET /api/sessions/{id}/messages` sends at once. */
export const earlierPageLimit = 500

/** An earlier chat's name: when it ended, as "Chat until 8 Dec 2026, 14:05". */
export function earlierChatTitle(earlier: EarlierChat, locale?: string): string {
  const when = new Date(earlier.endedAt).toLocaleString(locale, { dateStyle: 'medium', timeStyle: 'short' })
  return `Chat until ${when}`
}
