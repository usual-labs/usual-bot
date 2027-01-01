/**
 * What scrolls sideways inside a message. The message's own swipe waits for it: one quick swipe
 * passes both their starts at once, and the message took it, so a wide table didn't scroll.
 */
import { type ComponentProps, createContext, useContext, useRef, useState } from 'react'
import { type PanGesture, ScrollView } from 'react-native-gesture-handler'
import { asTallAsInside } from '../kit/rows'

/** The swipe of the message around it; none outside a chat. */
export const MessageSwipe = createContext<PanGesture | null>(null)

/** Where all of it fits there's nothing to scroll, and the swipe is the message's. */
export function Sideways(props: Pick<ComponentProps<typeof ScrollView>, 'children' | 'contentContainerStyle' | 'onScroll' | 'scrollEventThrottle'>) {
  const swipe = useContext(MessageSwipe)
  const [scrolls, setScrolls] = useState(true)
  const sizes = useRef({ room: 0, content: 0 })
  const measure = (size: Partial<typeof sizes.current>) => {
    const { room, content } = Object.assign(sizes.current, size)
    if (room > 0 && content > 0) setScrolls(content - room > 1)
  }
  return (
    <ScrollView
      {...props}
      horizontal
      testID="sideways"
      style={asTallAsInside}
      showsHorizontalScrollIndicator={false}
      block={swipe ?? undefined}
      enabled={scrolls}
      scrollEnabled={scrolls}
      // A tap on what's inside shows at once, as in React Native's own.
      delaysChildPressedState={false}
      onLayout={({ nativeEvent }) => measure({ room: nativeEvent.layout.width })}
      onContentSizeChange={(content) => measure({ content })}
    />
  )
}
