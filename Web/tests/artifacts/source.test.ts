/** What's asked of the gateway about artifacts, when its answer gets lost (src/model/artifacts/source.ts). */
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { ApiFailure } from '@/api'
import { type GatewayHTTP, GatewayHTTPFailure } from '@/gateway/http'
import { GatewayArtifacts } from '@/model/artifacts/source'

beforeEach(() => void vi.useFakeTimers())
afterEach(() => void vi.useRealTimers())

const add = [['INSERT INTO cards (title) VALUES (?)', ['Film']]] as [string, unknown][]
const saved = { answers: [{ columns: [], rows: [], changes: 1, last_id: 7 }], was: 'd1', data_revision: 'd2' }
const lost = () => Promise.reject(new ApiFailure(0, 'offline', 'The app can’t be reached.'))
const refused = (status: number) => () => Promise.reject(new GatewayHTTPFailure(status, `HTTP ${status}`, { detail: 'no such table: crads' }))
const never = () => new Promise<never>(() => {})

/** A gateway that answers each request in turn, and the last way from then on. */
function source(...answers: Array<() => Promise<unknown>>) {
  const bodies: Array<{ write: boolean; id?: string; age?: number }> = []
  const http = ((_path: string, init: { body: (typeof bodies)[number] }) => {
    bodies.push(init.body)
    return answers[Math.min(bodies.length, answers.length) - 1]()
  }) as unknown as GatewayHTTP
  return { bodies, artifacts: new GatewayArtifacts('gw', 'scout', http, () => never as never) }
}
/** What came of it within a minute. */
async function outcome(asked: Promise<unknown>) {
  let came: unknown = 'nothing yet'
  asked.then((answer) => (came = answer), (error: unknown) => (came = error))
  await vi.advanceTimersByTimeAsync(60_000)
  return came
}

it('sends a change again when its answer got lost, as the same one', async () => {
  // Unreachable, a proxy's word for that, and one that hangs, as after the network changed.
  const { bodies, artifacts } = source(lost, refused(502), never, async () => saved)
  expect(await outcome(artifacts.ask('board', add, true))).toEqual({ answers: saved.answers, was: 'd1', now: 'd2' })
  expect(bodies).toHaveLength(4)
  expect(new Set(bodies.map(({ id }) => id)).size).toBe(1)
  const ages = bodies.map(({ age }) => age!)
  expect(ages[0]).toBe(0)
  // The gateway takes one from before it started for one that may be saved already.
  expect(ages[3]).toBeGreaterThan(8)
  expect(ages).toEqual(ages.toSorted((left, right) => left - right))
})

it('gives each change an ID of its own, and a read none', async () => {
  const { bodies, artifacts } = source(async () => saved)
  for (const write of [true, true, false]) await artifacts.ask('board', add, write)
  expect(bodies[0].id).not.toBe(bodies[1].id)
  expect(bodies[2]).toEqual({ statements: add, write: false })
})

it('stops at a refusal, and after a while with no answer', async () => {
  const wrong = source(refused(400))
  expect(await outcome(wrong.artifacts.ask('board', add, true))).toMatchObject({ status: 400 })
  expect(wrong.bodies).toHaveLength(1)
  const gone = source(lost)
  expect(await outcome(gone.artifacts.ask('board', add, true))).toMatchObject({ code: 'offline' })
  expect(gone.bodies).toHaveLength(4)
  const reads = source(lost)
  expect(await outcome(reads.artifacts.ask('board', add, false))).toMatchObject({ code: 'offline' })
  expect(reads.bodies).toHaveLength(1)
})
