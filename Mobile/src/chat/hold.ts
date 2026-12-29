/**
 * Touch and hold on a message opens its sheet, wherever the finger is: on its words, or on something
 * in it that a tap opens. Those take the finger first, so each hands a hold on.
 */
import { createContext, useContext } from 'react'
import type { MenuEntry } from '@/components/menu'

/** `more`: what the thing under the finger adds to the message's own choices. */
export const Hold = createContext<((more?: MenuEntry[]) => void) | null>(null)

/** For a `Pressable` inside a message. */
export function useHold() {
  const hold = useContext(Hold)
  return { delayLongPress: 350, onLongPress: hold ? () => hold() : undefined }
}
