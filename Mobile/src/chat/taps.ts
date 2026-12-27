/**
 * The taps you feel in the chat or room on screen: a crisp one as your message goes, and a rounder,
 * heavier one as a Bot's lands, so you can tell them apart with the phone in a pocket. Port of
 * UsualUI/Thread's ReplyTaps.swift and ConversationHaptics.swift.
 */
import { useIsFocused } from '@react-navigation/native'
import * as Haptics from 'expo-haptics'
import { useEffect, useRef } from 'react'
import { AppState } from 'react-native'
import type { TranscriptItem } from '@/model/chat/transcriptItem'

interface Seen {
  /** The chat's load: one loaded again counts afresh, as its messages aren't arriving. */
  load: number
  replies: number
  isRunning: boolean
}

/**
 * Which of the Bots' messages tap. A turn that works through tools brings several on the way to its
 * reply, and a firm tap for each would buzz: the first taps, and the turn's end taps again when more
 * came after it. A message with no turn running, such as a routine's, taps on its own.
 */
export class ReplyTaps {
  private seen: Seen | null = null
  private hasTapped = false
  private hasMore = false

  /** Takes in the chat as it is now, and answers whether to tap. */
  update(now: Seen): boolean {
    const before = this.seen
    this.seen = now
    if (!before || before.load !== now.load) {
      this.hasTapped = this.hasMore = false
      return false
    }
    let taps = false
    if (now.replies > before.replies) {
      if (this.hasTapped) this.hasMore = true
      else this.hasTapped = taps = true
    }
    if (!now.isRunning) {
      taps ||= this.hasMore
      this.hasTapped = this.hasMore = false
    }
    return taps
  }
}

/** The Bots' messages to you so far: a chat's replies, or what a room's members said. */
export function replyCount(items: readonly TranscriptItem[]): number {
  let count = 0
  for (const { content } of items) if (content.kind === 'assistant' || content.kind === 'member') count++
  return count
}

export const sentTap = () => void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Rigid)

export function useReplyTaps(load: number, replies: number, isRunning: boolean) {
  const taps = useRef<ReplyTaps | null>(null)
  taps.current ??= new ReplyTaps()
  const isFocused = useIsFocused()
  // Not for what changed while you were elsewhere, such as an answer from a notification.
  const isFelt = useRef(isFocused)
  isFelt.current = isFocused
  useEffect(() => {
    if (taps.current!.update({ load, replies, isRunning }) && isFelt.current && AppState.currentState === 'active') void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium)
  }, [load, replies, isRunning])
}
