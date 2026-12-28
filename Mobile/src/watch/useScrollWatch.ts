import { useCallback, useEffect, useMemo, useRef } from 'react'
import { Keyboard, type NativeScrollEvent, type NativeSyntheticEvent } from 'react-native'
import { stopwatch, watch } from '@/model/watch/watch'
import { native } from '../../modules/trial-watch'

/** Still for this long, a scroll is over. */
const restMs = 180
/** A move this big that no finger and no jump of ours asked for is one you'd notice. */
const jumpPoints = 12
/** A drop this big between two events is no part of a glide to the end. */
const dropPoints = 100
/** The keyboard takes the chat along as it starts to move: told as one move, seen as a slide. */
const keyboardMs = 150

/**
 * Measures a list: how many frames came late in each scroll, and whether what you were reading
 * moved by itself. Only while something scrolls, so it costs nothing at rest.
 */
export function useScrollWatch(name: string, chat: string | null) {
  const state = useRef({ y: 0, height: 0, isScrolling: false, byFinger: false, expected: 0, toEnd: false, keyboard: 0, timer: null as ReturnType<typeof setTimeout> | null, ms: stopwatch(), from: 0 })

  const end = useCallback(async () => {
    const now = state.current
    if (!now.isScrolling) return
    now.isScrolling = false
    now.byFinger = false
    const frames = await native?.framesStop()
    watch('scroll.done', { list: name, chat, points: Math.round(Math.abs(now.y - now.from)), ...frames, ms: now.ms() })
  }, [name, chat])

  useEffect(() => {
    const moves = (['keyboardWillShow', 'keyboardWillHide'] as const).map((name) => Keyboard.addListener(name, () => (state.current.keyboard = Date.now())))
    return () => moves.forEach((move) => move.remove())
  }, [])

  useEffect(
    () => () => {
      if (state.current.timer) clearTimeout(state.current.timer)
      void end()
    },
    [end]
  )

  return useMemo(() => {
    const begin = (byFinger: boolean) => {
      const now = state.current
      now.byFinger ||= byFinger
      if (now.isScrolling) return
      Object.assign(now, { isScrolling: true, ms: stopwatch(), from: now.y })
      void native?.framesStart()
    }
    return {
      /** Call before the app itself moves the list. */
      expectMove: (to?: 'end') => {
        Object.assign(state.current, { expected: Date.now(), toEnd: to === 'end' })
      },
      handlers: {
        onScrollBeginDrag: () => begin(true),
        onScroll: (event: NativeSyntheticEvent<NativeScrollEvent>) => {
          const { contentOffset, contentSize } = event.nativeEvent
          const now = state.current
          const moved = contentOffset.y - now.y
          const grew = Math.round(contentSize.height - now.height)
          const isOurs = Date.now() - now.expected < 1_000
          const isJump = isOurs ? now.toEnd && -moved > dropPoints : Math.abs(moved) > jumpPoints
          const isKeyboard = Date.now() - now.keyboard < keyboardMs
          if (!now.byFinger && !isKeyboard && now.height > 0 && isJump) watch('chat.jumped', { list: name, chat, points: Math.round(moved), grew, going_to_end: isOurs })
          if (now.byFinger || isOurs) begin(false)
          now.y = contentOffset.y
          now.height = contentSize.height
          if (!now.isScrolling) return
          if (now.timer) clearTimeout(now.timer)
          now.timer = setTimeout(() => void end(), restMs)
        }
      }
    }
  }, [name, chat, end])
}
