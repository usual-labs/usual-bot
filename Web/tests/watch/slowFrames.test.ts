import { expect, it } from 'vitest'
import { type LongFrame, slowFrame } from '@/model/watch/slowFrames'

const origin = 'http://127.0.0.1:52011'
const script = { duration: 40, invoker: 'TimerHandler:setTimeout', invokerType: 'user-callback', sourceURL: `${origin}/assets/index-B1c2.js`, sourceFunctionName: 'tick', sourceCharPosition: 77, forcedStyleAndLayoutDuration: 0 }
const frame = (scripts: LongFrame['scripts']): LongFrame => ({ duration: 400, startTime: 1_000, blockingDuration: 350, styleAndLayoutStart: 1_310, scripts })

it('says how a slow frame was spent, and the code that took longest', () => {
  const click = { ...script, duration: 260, invoker: 'BUTTON#message-of-Forge.onclick', invokerType: 'event-listener', sourceFunctionName: 'openTable', sourceCharPosition: 4_021, forcedStyleAndLayoutDuration: 180 }
  expect(slowFrame(frame([script, click]), origin)).toEqual({
    ms: 400,
    blocked_ms: 350,
    code_ms: 300,
    measure_ms: 180,
    draw_ms: 90,
    by: 'BUTTON.onclick',
    at: 'openTable index-B1c2.js:4021',
    worst_ms: 260
  })
})

it('leaves out addresses, and says when it was all drawing', () => {
  const picture = { ...script, invoker: 'IMG[src=http://127.0.0.1:52011/api/files/private.png].onload', invokerType: 'event-listener', sourceURL: 'https://example.com/private.js', sourceFunctionName: '' }
  expect(slowFrame(frame([picture]), origin)).toMatchObject({ by: 'IMG.onload', at: 'unnamed elsewhere:77' })
  expect(slowFrame(frame([{ ...picture, invoker: `${origin}/assets/private name.js`, invokerType: 'module-script' }]), origin)).toMatchObject({ by: 'module-script' })
  expect(slowFrame(frame([]), origin)).toEqual({ ms: 400, blocked_ms: 350, code_ms: 0, measure_ms: 0, draw_ms: 90 })
})
