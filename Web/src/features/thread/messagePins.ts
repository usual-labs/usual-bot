/**
 * Port of `MessagePins` in UsualUI/Thread/ChatFinder.swift: Pin and Unpin in a message's menu, kept
 * in this browser with the chat's draft (`ChatKeeps`). Hermes has no pins, so another browser or
 * device doesn't see them.
 */
import { announce } from '@/components/announce'
import type { MessagePins } from '@/features/thread/messageActions'
import { chatKeeps } from '@/model/chat/chatKeeps'
import { canPin, isPinOf, pinOf } from '@/model/chat/pinnedMessage'
import type { TranscriptItem } from '@/model/chat/transcriptItem'
import type { GatewayModel } from '@/model/gateway/GatewayModel'

/** Pins kept for `chat`; `author` names who wrote a message, for the pinned bar. */
export function messagePins(gateway: GatewayModel, chat: string, author: (item: TranscriptItem) => string): MessagePins {
  const keeps = chatKeeps(gateway)
  return {
    canPin,
    isPinned: (item) => keeps.pins(chat).some((pin) => isPinOf(pin, item)),
    toggle: (item) => {
      const pins = keeps.pins(chat)
      const index = pins.findIndex((pin) => isPinOf(pin, item))
      if (index >= 0) {
        keeps.setPins(
          chat,
          pins.filter((_, place) => place !== index)
        )
        announce('Unpinned')
        return
      }
      const pin = pinOf(item, author(item))
      if (!pin) return
      keeps.setPins(chat, [...pins, pin])
      announce('Pinned')
    }
  }
}
