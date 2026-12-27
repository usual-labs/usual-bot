/** Port of UsualUITests/CallHearingTests.swift and the turn half of GatewayCallTests.swift. */
import { describe, expect, it } from 'vitest'
import { CallWatch, noticeText, type CallNotice } from '@/model/voice/callWatch'
import { NoiseFloor, TurnDetector, type TurnEvent } from '@/model/voice/turnDetector'

/** What `detector` made of `seconds` of samples every 50 ms from `start`. */
function feed(detector: TurnDetector, start: number, seconds: number, decibels: number | ((time: number) => number), overBot = false): Array<[TurnEvent, number]> {
  const events: Array<[TurnEvent, number]> = []
  for (let time = start; time < start + seconds - 0.0001; time += 0.05) {
    const event = detector.heard(typeof decibels === 'number' ? decibels : decibels(time), time, overBot)
    if (event) events.push([event, time])
  }
  return events
}
const names = (events: Array<[TurnEvent, number]>) => events.map(([event]) => event)
/** A voice that rises and falls between words, around `level`. */
const speech = (level: number) => (time: number) => level + 6 * Math.sin(time * 9)
const hum = (level: number, by = 1.5) => (time: number) => level + by * Math.sin(time * 40)

describe('TurnDetector', () => {
  it('starts and ends turns on a quiet microphone', () => {
    const detector = new TurnDetector()
    expect(feed(detector, 0, 2, -60)).toEqual([])
    expect(names(feed(detector, 2, 3, speech(-40)))).toEqual(['started'])
    expect(names(feed(detector, 5, 2, -60))).toEqual(['ended'])
    expect(names(feed(detector, 7, 2, speech(-40)))).toEqual(['started'])
  })

  it('takes steady noise, and the silence before the first buffer, for no one', () => {
    expect(feed(new TurnDetector(), 0, 20, hum(-35))).toEqual([])
    const detector = new TurnDetector()
    expect(feed(detector, 0, 0.3, NoiseFloor.silence)).toEqual([])
    expect(feed(detector, 0.3, 15, hum(-35))).toEqual([])
  })

  it('ignores the microphone settling', () => {
    const detector = new TurnDetector()
    expect(feed(detector, 0, 0.4, (time) => -85 + 45 * time)).toEqual([])
    expect(feed(detector, 0.4, 15, (time) => -50 + Math.sin(time * 30))).toEqual([])
  })

  it('ends a turn in a loud room, and one a fan started', () => {
    const loud = new TurnDetector()
    expect(feed(loud, 0, 2, -30)).toEqual([])
    expect(names(feed(loud, 2, 2, speech(-12)))).toEqual(['started'])
    expect(names(feed(loud, 4, 1.5, -30))).toEqual(['ended'])
    const fan = new TurnDetector()
    feed(fan, 0, 2, -60)
    const events = feed(fan, 2, 25, hum(-35))
    expect(names(events)).toEqual(['started', 'ended'])
    expect(events[1]![1]).toBeLessThan(2 + TurnDetector.longestTurn)
    expect(feed(fan, 27, 10, hum(-35))).toEqual([])
  })

  it('caps a turn at 30 s and then waits for a quiet moment', () => {
    const detector = new TurnDetector()
    const events: Array<[TurnEvent, number]> = []
    for (let step = 0; step < 320; step++) {
      const event = detector.heard(-15, step / 10)
      if (event) events.push([event, step / 10])
    }
    expect(names(events)).toEqual(['started', 'ended'])
    expect(Math.abs(events[1]![1] - events[0]![1] - TurnDetector.longestTurn)).toBeLessThan(0.15)
    expect(detector.waitsForQuiet).toBe(true)
    expect(detector.heard(-60, 32)).toBeNull()
    expect(detector.waitsForQuiet).toBe(false)
    expect([32.1, 32.2, 32.3].map((time) => detector.heard(-15, time))).toEqual([null, null, 'started'])
  })

  it('keeps a long sentence one turn', () => {
    const detector = new TurnDetector()
    feed(detector, 0, 2, -62)
    const talk = feed(detector, 2, 8, (time) => (time >= 7.5 && time < 8.7 ? -49 : -40) + 6 * Math.sin(time * 8 * Math.PI))
    expect(names(talk)).toEqual(['started'])
    expect(names(feed(detector, 10, 2, -62))).toEqual(['ended'])
  })

  it('learns nothing from a mute, which ends a turn', () => {
    const detector = new TurnDetector()
    feed(detector, 0, 2, -45)
    expect(names(feed(detector, 2, 1, -15))).toEqual(['started'])
    const events: TurnEvent[] = []
    for (let time = 3; time < 8; time += 0.05) {
      const event = detector.muted(time)
      if (event) events.push(event)
    }
    expect(events).toEqual(['ended'])
    expect(feed(detector, 8, 3, -45)).toEqual([])
    expect(names(feed(detector, 11, 2, speech(-25)))).toEqual(['started'])
  })

  it('takes a louder, longer voice to cut the Bot off', () => {
    const detector = new TurnDetector()
    feed(detector, 0, 2, -60)
    detector.startAfter = TurnDetector.bargeInAfter
    expect(feed(detector, 2, 3, (time) => -40 + 3 * Math.sin(time * 9), true)).toEqual([])
    expect(feed(detector, 5, 0.3, -25, true)).toEqual([])
    expect(feed(detector, 5.3, 0.2, -60, true)).toEqual([])
    expect(names(feed(detector, 5.5, 0.6, -25, true))).toEqual(['started'])
  })

  it('keeps the turn open while words come', () => {
    const detector = new TurnDetector()
    feed(detector, 0, 2, -60)
    feed(detector, 2, 0.5, -30)
    detector.heardWords(3.4)
    expect(feed(detector, 2.5, 1.9, -60)).toEqual([])
    expect(names(feed(detector, 4.4, 0.3, -60))).toEqual(['ended'])
  })
})

describe('CallWatch', () => {
  /** `watch` fed every 100 ms: the notices it raised. */
  function wait(watch: CallWatch, start: number, seconds: number, sound: (time: number) => boolean): CallNotice[] {
    const raised: CallNotice[] = []
    for (let time = start; time < start + seconds - 0.0001; time += 0.1) {
      const notice = watch.waiting(sound(time), time)
      if (notice) raised.push(notice)
    }
    return raised
  }

  it('says once that sound isn’t becoming a turn', () => {
    const watch = new CallWatch()
    expect(wait(watch, 0, 5, () => true)).toEqual([])
    expect(wait(watch, 5, 2, () => true)).toEqual(['notHeard'])
    expect(wait(watch, 7, 10, () => true)).toEqual([])
    watch.turnStarted()
    expect(watch.notice).toBeNull()
  })

  it('starts the count again only after a long quiet, and doesn’t count a pause', () => {
    expect(wait(new CallWatch(), 0, 9.5, (time) => time % 3 < 2)).toEqual(['notHeard'])
    const quiet = new CallWatch()
    wait(quiet, 0, 4, () => true)
    wait(quiet, 4, 4.5, () => false)
    expect(wait(quiet, 8.5, 4, () => true)).toEqual([])
    const paused = new CallWatch()
    wait(paused, 0, 3, () => true)
    paused.pause()
    expect(wait(paused, 30, 2.5, () => true)).toEqual([])
  })

  it('says so after two turns running with no words', () => {
    const watch = new CallWatch()
    expect([0, 0, 0].map((count) => watch.turnEnded(count))).toEqual([null, 'noWords', null])
    expect(watch.turnEnded(4)).toBeNull()
    expect(watch.notice).toBeNull()
    expect([0, 3, 0].map((count) => watch.turnEnded(count))).toEqual([null, null, null])
    expect(noticeText('noWords')).toContain('microphone')
  })
})
