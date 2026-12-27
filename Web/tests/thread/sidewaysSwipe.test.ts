/** Port of UsualUITests/SidewaysSwipeTests.swift, with a page's own way of telling gestures apart (src/features/thread/sidewaysSwipe.ts). */
import { describe, expect, it } from 'vitest'
import { replyReach, resisted, SidewaysSwipe, swipesToReply, timesWidth, WheelGesture } from '@/features/thread/sidewaysSwipe'

describe('a sideways swipe', () => {
  it('to the left shows the times, no further than they are wide', () => {
    const swipe = new SidewaysSwipe({ canReply: true })
    expect(swipe.moved(-2, 0)).toEqual({ kind: 'hold' })
    expect(swipe.moved(-3, 1)).toEqual({ kind: 'times', distance: 5 })
    expect(swipe.moved(-200, 0)).toEqual({ kind: 'times', distance: timesWidth })
    expect(swipe.moved(300, 0)).toEqual({ kind: 'times', distance: 0 })
  })

  it('to the right over a message replies once it’s past the reach, and resists there', () => {
    const swipe = new SidewaysSwipe({ canReply: true })
    expect(swipe.moved(30, 0)).toEqual({ kind: 'reply', distance: 30 })
    expect(swipe.replies).toBe(false)
    expect(swipe.moved(46, 0)).toEqual({ kind: 'reply', distance: replyReach + 5 })
    expect(swipe.replies).toBe(true)
    expect(resisted(-4, 10)).toBe(0)
  })

  it('is the conversation’s when it goes up or down, or nothing there can be replied to', () => {
    const up = new SidewaysSwipe({ canReply: true })
    expect(up.moved(0, -1)).toEqual({ kind: 'pass' })
    expect(up.moved(-90, 0)).toEqual({ kind: 'pass' })
    expect(new SidewaysSwipe({}).moved(20, 0)).toEqual({ kind: 'pass' })
    expect(new SidewaysSwipe({ canReply: true }).moved(5, 4)).toEqual({ kind: 'pass' })
  })

  it('is the table’s under the fingers while it has more to show that way', () => {
    expect(new SidewaysSwipe({ takesLeft: true }).moved(-20, 0)).toEqual({ kind: 'pass' })
    expect(new SidewaysSwipe({ canReply: true, takesRight: true }).moved(20, 0)).toEqual({ kind: 'pass' })
    expect(new SidewaysSwipe({ canReply: true, takesRight: true }).moved(-20, 0).kind).toBe('times')
  })

  it('waits for a finger on a screen to show which way it goes', () => {
    const swipe = new SidewaysSwipe({ canReply: true }, { decideAfter: 8, resistsTimes: true, heldLater: true })
    expect(swipe.moved(0, 1)).toEqual({ kind: 'hold' })
    expect(swipe.moved(-104, 0)).toEqual({ kind: 'times', distance: timesWidth + 10 })
  })
})

it('replies to words, and on a phone to reports and results too', () => {
  const kinds = (phone: boolean) => (['user', 'assistant', 'member', 'routine', 'background', 'tool'] as const).filter((kind) => swipesToReply({ content: { kind } as never }, phone))
  expect(kinds(false)).toEqual(['user', 'assistant', 'member'])
  expect(kinds(true)).toEqual(['user', 'assistant', 'member', 'routine', 'background'])
})

describe('a trackpad’s wheel events', () => {
  it('are one gesture until they pause', () => {
    const wheel = new WheelGesture()
    expect([2, 6, 9, 8, 12].map((size, index) => wheel.step(index * 16, size))).toEqual(['began', 'moved', 'moved', 'moved', 'moved'])
    expect(wheel.step(500, 3)).toBe('began')
  })

  it('coast once they only slow down, until the fingers push again', () => {
    const wheel = new WheelGesture()
    const steps = [10, 20, 30, 27, 24, 21, 19, 17, 15].map((size, index) => wheel.step(index * 16, size))
    expect(steps.slice(0, 7)).toEqual(['began', 'moved', 'moved', 'moved', 'moved', 'moved', 'moved'])
    expect(steps.at(-1)).toBe('coasting')
    expect(wheel.step(9 * 16, 13)).toBe('coasting')
    expect(wheel.step(10 * 16, 40)).toBe('began')
  })
})
