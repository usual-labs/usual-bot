/**
 * Touch and hold on a message opens its sheet, wherever the finger is: on its words, or on something
 * in it that a tap opens. Those take the finger first, so each hands a hold on.
 */
import { createContext, useContext } from 'react'

export const Hold = createContext<(() => void) | null>(null)

/** For a `Pressable` inside a message. */
export function useHold() {
  const hold = useContext(Hold)
  return { delayLongPress: 350, onLongPress: hold ?? undefined }
}
