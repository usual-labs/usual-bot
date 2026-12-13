/**
 * Port of RoutineOptionsTests.swift, RoutineClockTests.swift and RoutineOutcomeTests.swift: a
 * routine's options, the clock it keeps, runs that didn't start or were stopped, and Stop.
 */
import { afterEach, describe, expect, it, vi } from 'vitest'
import { demoRoutineList } from '@/demo/profileRoutines'
import { GatewayHTTPFailure } from '@/gateway/http'
import { GatewayRoutines } from '@/model/routines/backend'
import { otherClock } from '@/model/routines/clock'
import { createBody, draftFrom, draftUpdates, emptyDraft } from '@/model/routines/draft'
import { allFeatures, deliveryApps, featuresOf, noFeatures, versionParts } from '@/model/routines/features'
import { deliveryOf, deliveryPlaces, parseRoutine } from '@/model/routines/routine'
import { RoutineList } from '@/model/routines/RoutineList'
import { parseRun } from '@/model/routines/run'
import { makeField } from '@/model/routines/template'
import { choiceExpression, choiceFrom, isOneOffSchedule, plainWords, sameSchedule } from '@/model/routines/schedule'
import { fakeHTTP } from '../model/fakes'

/** A job with the fields Hermes 0.22.6 and later keep: `repeat`, `context_from`, `catch_up` and the run the ledger holds. */
function optionsJob(fields: { repeat?: unknown; context?: unknown; catchUp?: unknown; live?: unknown; lastStatus?: string } = {}) {
  return {
    id: 'a1b2c3',
    name: 'Deploy watch',
    prompt: 'Look at the deploy queue',
    schedule: { kind: 'interval', minutes: 30, display: 'every 30m' },
    schedule_display: 'every 30m',
    enabled: true,
    state: 'scheduled',
    next_run_at: '2026-12-08T10:30:00+00:00',
    last_run_at: '2026-12-08T10:00:00+00:00',
    last_status: fields.lastStatus ?? 'ok',
    deliver: 'local',
    repeat: fields.repeat ?? { times: null, completed: 0 },
    context_from: fields.context ?? null,
    catch_up: fields.catchUp ?? null,
    live_execution: fields.live ?? null
  }
}

/** A job as `cron/jobs.py` stores it: `next_run_at` carries the offset of the clock it runs on. */
function clockJob(next: string | null = '2026-12-08T08:00:00+00:00', zone?: string, lastStatus = 'ok', lastError: string | null = null) {
  return {
    id: 'brief',
    name: 'Morning briefing',
    prompt: 'Produce a concise morning briefing',
    schedule: { kind: 'cron', expr: '0 8 * * *', display: '0 8 * * *' },
    schedule_display: '0 8 * * *',
    enabled: true,
    state: 'scheduled',
    next_run_at: next,
    last_run_at: '2026-12-07T00:07:12.512345+00:00',
    last_status: lastStatus,
    last_error: lastError,
    deliver: 'bot-chat:scout',
    skills: ['google-workspace'],
    ...(zone ? { timezone: zone } : {})
  }
}

/** What Hermes's pre-run check stores when an attached skill isn't set up (`scheduler_preflight.py`). */
const notReady = "attached skill 'google-workspace' is not ready: missing env $GOOGLE_CLIENT_SECRET. Provide the missing prerequisites or detach the skill from this job."
/** The run's session, started a minute before the job was marked. */
const lastRun = Date.parse('2026-12-07T00:07:12.512Z') / 1000

const base = '/api/cron/jobs'
const scout = (routes: Record<string, (body: unknown) => unknown>) => {
  const http = fakeHTTP(routes)
  const routines = new RoutineList('scout', new GatewayRoutines('scout', () => http, async () => allFeatures))
  routines.deviceTimeZone = 'Europe/Berlin'
  return { http, routines }
}

afterEach(() => {
  vi.useRealTimers()
})

describe('a routine’s options', () => {
  it('reads them', () => {
    const plain = parseRoutine(optionsJob())!
    expect(plain).toMatchObject({ repeatTimes: undefined, continuity: false, catchUp: undefined, isRunningNow: false })
    const set = parseRoutine(optionsJob({ repeat: { times: 5, completed: 2 }, context: ['self', 'upstream1'], catchUp: false, live: { id: 'exec-1' }, lastStatus: 'cancelled' }))!
    expect(set).toMatchObject({
      repeatTimes: 5,
      repeatCompleted: 2,
      continuity: true,
      contextFrom: ['upstream1'],
      catchUp: false,
      isRunningNow: true,
      lastRunCancelled: true,
      lastRunFailed: false,
      scheduleKind: 'interval'
    })
  })

  it('sends them only where the gateway takes them', () => {
    const draft = { ...emptyDraft(), prompt: 'Look', schedule: 'every 30m', delivery: deliveryOf('local', 'ops'), repeatTimes: 3, continuity: true, catchUp: true }
    const old = createBody(draft, 'ops', 'UTC', noFeatures)
    expect([old.repeat, old.context_from, old.catch_up]).toEqual([undefined, undefined, undefined])
    const now = createBody(draft, 'ops', 'UTC', allFeatures)
    expect(now).toMatchObject({ repeat: 3, context_from: ['self'], catch_up: true })
    // A one-off runs once whatever the count says.
    expect(createBody({ ...draft, schedule: 'in 2h' }, 'ops', 'UTC', allFeatures).repeat).toBeUndefined()
  })

  it('edits send only the options that changed', () => {
    const routine = parseRoutine(optionsJob({ repeat: { times: 5, completed: 2 }, context: ['upstream1'] }))!
    const draft = draftFrom(routine, 'ops')
    expect(draftUpdates(draft, routine, 'ops')).toEqual({})
    const updates = draftUpdates({ ...draft, repeatTimes: null, continuity: true, catchUp: false }, routine, 'ops')
    expect(updates).toEqual({ repeat: { times: null, completed: 2 }, context_from: ['upstream1', 'self'], catch_up: false })
  })

  it('follows the gateway’s version', () => {
    expect(featuresOf(undefined)).toEqual(noFeatures)
    expect(featuresOf('0.22.5')).toEqual(noFeatures)
    expect(featuresOf('0.22.6')).toEqual({ stop: true, stopAfter: true, missedRuns: true, continuity: false })
    expect(featuresOf('v0.23.6.dev0')).toEqual(allFeatures)
    expect(featuresOf('1.0')).toEqual(allFeatures)
    expect(versionParts('0.23.6+abc')).toEqual([0, 23, 6])
  })

  it('round-trips an interval and a one-off', () => {
    const interval = choiceFrom('every 120m')
    expect(interval).toMatchObject({ preset: 'interval', amount: 2, unit: 'h' })
    expect(choiceExpression(interval)).toBe('every 2h')
    // Saved untouched, it isn't sent again: that would move its next run.
    expect(sameSchedule('every 2h', 'every 120m')).toBe(true)
    expect(sameSchedule('in 3h', 'in 180m')).toBe(true)
    expect(sameSchedule('every 2h', 'every 3h')).toBe(false)
    expect(sameSchedule('every monday 9am', 'every monday 10am')).toBe(false)
    expect(sameSchedule('0 9 * 1 *', '0 9 * * *')).toBe(false)
    expect(choiceFrom('in 30m')).toMatchObject({ preset: 'once', amount: 30, unit: 'm' })
    expect(isOneOffSchedule('in 30m')).toBe(true)
    expect(isOneOffSchedule('every 30m')).toBe(false)
    expect(plainWords('in 3h', 'en-US')).toBe('Once, in 3 hours')
  })

  it('offers the messaging apps, not its own choices', () => {
    const answer = {
      targets: [
        { id: 'local', name: 'Local' },
        { id: 'bot-chat:ops', name: 'Ops' },
        { id: 'inbox', name: 'Inbox' },
        { id: 'telegram', name: 'Telegram', home_target_set: true },
        { id: 'discord', name: 'Discord', home_target_set: false },
        { id: 'slack' }
      ]
    }
    expect(deliveryApps(answer)).toEqual([
      { id: 'telegram', name: 'Telegram', hasHome: true },
      { id: 'discord', name: 'Discord', hasHome: false },
      { id: 'slack', name: 'slack', hasHome: true }
    ])
    expect(deliveryOf('inbox', 'ops')).toEqual({ kind: 'inbox' })
    expect(deliveryPlaces('inbox,telegram', 'ops')).toBe('the Inbox and Telegram')
  })
})

describe('a run’s row', () => {
  it('says why a stopped run stopped and how long it took', () => {
    const run = parseRun({ id: 'sess-1', started_at: 1_000, ended_at: 1_134, message_count: 4, title: 'CANCELLED · cancelled on request (Stop)' })!
    expect(run).toMatchObject({ status: 'cancelled', reason: 'cancelled on request (Stop)', ended: 1_134_000 })
  })

  it('reads a missed script run', () => {
    const run = parseRun({ id: 'cron_output:a1:exec:0', started_at: 1_000, ended_at: 1_000, source: 'cron_output', title: 'MISSED · missed ×3 (skipped, catch-up off)' })!
    expect(run).toMatchObject({ status: 'missed', reason: 'missed ×3 (skipped, catch-up off)', isScriptOnly: true })
  })

  it('is live only while the scheduler owns it', () => {
    const row = (fields: Record<string, unknown>) => ({ id: 'local-1', source: 'cron', started_at: lastRun - 60, ended_at: null, ...fields })
    // A blocked run: Hermes made the session, then never asked the Bot anything. The activity window still calls it active for five minutes.
    expect(parseRun(row({ is_active: true, scheduler_owned: false, message_count: 0 }))!.status).toBe('didNotRun')
    expect(parseRun(row({ is_active: false, scheduler_owned: true, message_count: 4 }))!.status).toBe('running')
    expect(parseRun(row({ is_active: true, scheduler_owned: false, message_count: 4 }))!.status).toBe('incomplete')
    // A gateway older than `scheduler_owned` has only the activity window to go on.
    expect(parseRun(row({ is_active: true }))!.status).toBe('running')
  })
})

describe('the clock a routine keeps', () => {
  it('is the zone a job is pinned to, else its next run’s offset', () => {
    expect(parseRoutine(clockJob('2026-12-08T08:00:00-05:00', 'America/New_York'))!.timeZone).toEqual({ kind: 'zone', id: 'America/New_York' })
    // Seen on a UTC gateway: "Every day at 8:00 AM" ran at 9:00 in Berlin.
    expect(parseRoutine(clockJob())!.timeZone).toEqual({ kind: 'offset', minutes: 0 })
    expect(parseRoutine(clockJob('2026-12-08T08:00:00Z'))!.timeZone).toEqual({ kind: 'offset', minutes: 0 })
    expect(parseRoutine({ ...clockJob(null), last_run_at: null })!.timeZone).toBeUndefined()
  })

  it('is named only when it isn’t the browser’s', () => {
    const utc = parseRoutine(clockJob())!
    expect(otherClock(utc, 'Europe/Berlin')).toEqual({ kind: 'offset', minutes: 0 })
    // GMT in December.
    expect(otherClock(utc, 'Europe/London')).toBeNull()
    expect(otherClock(parseRoutine(clockJob('2026-12-08T08:00:00+01:00'))!, 'Europe/Berlin')).toBeNull()
    expect(otherClock(parseRoutine(clockJob('2026-12-08T08:00:00+01:00', 'Europe/Berlin'))!, 'Europe/Berlin')).toBeNull()
  })

  it('names the clock beside times on another one', () => {
    const plain = (text: string) => text.replace(/\u202f/g, ' ')
    expect(plain(plainWords('0 8 * * *', 'en-US', { kind: 'offset', minutes: 0 }))).toBe('Every day at 8:00 AM UTC')
    expect(plain(plainWords('30 7 * * 1-5', 'en-US', { kind: 'zone', id: 'UTC' }))).toBe('Weekdays at 7:30 AM UTC')
    expect(plain(plainWords('0 9 * * 1', 'en-US', { kind: 'offset', minutes: 60 }))).toBe('Every Monday at 9:00 AM GMT+1')
    expect(plain(plainWords('0 8 * * *', 'en-US', null))).toBe('Every day at 8:00 AM')
    // No time of day, nothing to name.
    expect(plainWords('every 120m', 'en-US', { kind: 'offset', minutes: 0 })).toBe('Every 2 hours')
  })

  it('sends the browser’s zone with a new routine', async () => {
    let sent: Record<string, unknown> = {}
    const { routines } = scout({
      [`POST ${base}?profile=scout`]: (body) => {
        sent = body as Record<string, unknown>
        return clockJob(undefined, 'Europe/Berlin')
      },
      [`GET ${base}?profile=scout`]: () => [clockJob()]
    })
    await routines.create({ ...emptyDraft(), prompt: 'Brief me', schedule: '0 8 * * *' })
    expect(sent.timezone).toBe('Europe/Berlin')
  })

  it('sets a template’s routine to the browser’s clock, and keeps it when the gateway refuses', async () => {
    const template = {
      key: 'morning-brief',
      title: 'Morning briefing',
      summary: '',
      category: 'daily',
      fields: [makeField({ name: 'time', kind: 'time', label: 'What time?', defaultValue: '08:00' })],
      scheduleTemplate: '{minute} {hour} * * *'
    }
    const pinned = clockJob('2026-12-08T08:00:00+01:00', 'Europe/Berlin')
    let put: unknown = null
    const { routines } = scout({
      ['POST /api/cron/blueprints/instantiate?profile=scout']: () => clockJob(),
      [`PUT ${base}/brief?profile=scout`]: (body) => {
        put = body
        return pinned
      },
      [`GET ${base}?profile=scout`]: () => [pinned]
    })
    const made = await routines.createFromTemplate(template, { time: '08:00' }, { kind: 'thisChat' })
    expect(put).toEqual({ updates: { timezone: 'Europe/Berlin' } })
    expect(otherClock(made.routine, 'Europe/Berlin')).toBeNull()

    const { routines: refusing } = scout({
      ['POST /api/cron/blueprints/instantiate?profile=scout']: () => clockJob(),
      [`PUT ${base}/brief?profile=scout`]: () => {
        throw new GatewayHTTPFailure(400, 'Cron job field(s) cannot be updated: timezone', null)
      },
      [`GET ${base}?profile=scout`]: () => [clockJob()]
    })
    const kept = await refusing.createFromTemplate(template, { time: '08:00' }, { kind: 'thisChat' })
    expect(kept.routine.id).toBe('brief')
    // It runs on the gateway's clock, and says so.
    expect(otherClock(kept.routine, 'Europe/Berlin')).toEqual({ kind: 'offset', minutes: 0 })
  })

  it('is kept by the demo', async () => {
    const routines = demoRoutineList('nobody', Date.now(), [])
    routines.deviceTimeZone = 'Europe/Berlin'
    const made = await routines.create({ ...emptyDraft(), prompt: 'Brief me', schedule: '0 8 * * *' })
    expect(made?.timeZone).toEqual({ kind: 'zone', id: 'Europe/Berlin' })
  })
})

describe('a run that didn’t start', () => {
  const blocked = () => clockJob(undefined, undefined, 'blocked_config', `[blocked_config] ${notReady}`)

  it('isn’t a failed or finished one', () => {
    expect(parseRoutine(blocked())).toMatchObject({ lastRunBlocked: true, lastRunFailed: false, lastError: notReady })
    // Hermes alerts once; later blocks carry the silent marker.
    expect(parseRoutine(clockJob(undefined, undefined, 'blocked_config', `[blocked_config:silent] ${notReady}`))).toMatchObject({ lastRunBlocked: true, lastError: notReady })
    expect(parseRoutine(clockJob())).toMatchObject({ lastRunBlocked: false, lastError: undefined })
  })

  it('says so and why after Run Now', async () => {
    const { routines } = scout({
      [`POST ${base}/brief/trigger?profile=scout`]: () => blocked(),
      [`GET ${base}?profile=scout`]: () => [clockJob()]
    })
    await routines.refresh()
    routines.runNow(routines.routines[0]!)
    await vi.waitFor(() => expect(routines.outcomes.get('brief')).toEqual({ succeeded: false, message: `It didn’t run: ${notReady}` }))
  })

  it('marks the newest past run with what the job says of it', async () => {
    const rows = [
      { id: 'local-2', source: 'cron', started_at: lastRun - 60, ended_at: null, is_active: true, scheduler_owned: false, message_count: 0 },
      { id: 'local-1', source: 'cron', started_at: lastRun - 86_400, ended_at: lastRun - 86_000, end_reason: 'cron_complete', message_count: 3 }
    ]
    const { routines } = scout({
      [`GET ${base}/brief/runs?profile=scout&limit=30`]: () => ({ runs: rows }),
      [`GET ${base}?profile=scout`]: () => [blocked()]
    })
    await routines.refresh()
    const found = await routines.runs(routines.routines[0]!)
    expect(found.map((run) => run.status)).toEqual(['didNotRun', 'finished'])
    expect(found[0]!.reason).toBe(notReady)
    expect(found[1]!.reason).toBeUndefined()
  })

  it('reads a failed run’s session as failed, and leaves one started since as it is', async () => {
    const failed = clockJob(undefined, undefined, 'error', 'Provider timed out')
    const ended = { id: 'local-3', source: 'cron', started_at: lastRun - 60, ended_at: lastRun - 5, end_reason: 'cron_complete', message_count: 2 }
    const { routines } = scout({ [`GET ${base}/brief/runs?profile=scout&limit=30`]: () => ({ runs: [ended] }), [`GET ${base}?profile=scout`]: () => [failed] })
    await routines.refresh()
    expect(await routines.runs(routines.routines[0]!)).toMatchObject([{ status: 'failed', reason: 'Provider timed out' }])

    const running = { id: 'local-4', source: 'cron', started_at: lastRun + 600, ended_at: null, is_active: true, scheduler_owned: true, message_count: 1 }
    const { routines: later } = scout({ [`GET ${base}/brief/runs?profile=scout&limit=30`]: () => ({ runs: [running] }), [`GET ${base}?profile=scout`]: () => [failed] })
    await later.refresh()
    const found = await later.runs(later.routines[0]!)
    expect(found.map((run) => run.status)).toEqual(['running'])
    expect(found[0]!.reason).toBeUndefined()
  })

  it('shows in the demo', async () => {
    vi.useFakeTimers()
    const routines = demoRoutineList('atlas', Date.now(), [])
    const calendar = routines.routines.find((routine) => routine.lastRunBlocked)!
    routines.runNow(calendar)
    await vi.advanceTimersByTimeAsync(5000)
    expect(routines.outcomes.get(calendar.id)?.succeeded).toBe(false)
    const runs = await routines.runs(calendar)
    expect(runs[0]).toMatchObject({ status: 'didNotRun', reason: notReady })
  })
})

describe('Stop', () => {
  it('stops the demo’s running routine and says so', async () => {
    vi.useFakeTimers()
    const routines = demoRoutineList('ops', Date.now(), [])
    const deploys = routines.routine('deploys')!
    expect(routines.isRunning(deploys)).toBe(true)
    routines.stop(deploys)
    expect(routines.stopping.has('deploys')).toBe(true)
    await vi.advanceTimersByTimeAsync(4000)
    expect(routines.outcomes.get('deploys')).toEqual({ succeeded: true, message: 'Stopped. It runs again at its next time.' })
    expect(routines.stopping.has('deploys')).toBe(false)
    expect(routines.isRunning(routines.routine('deploys')!)).toBe(false)
    expect((await routines.runs(deploys))[0]).toMatchObject({ status: 'cancelled', reason: 'cancelled on request (Stop)' })
  })

  it('stops a Run Now, and its own answer doesn’t speak over Stop', async () => {
    vi.useFakeTimers()
    const routines = demoRoutineList('atlas', Date.now(), [])
    const pricing = routines.routine('pricing')!
    routines.runNow(pricing)
    await vi.advanceTimersByTimeAsync(500)
    routines.stop(pricing)
    await vi.advanceTimersByTimeAsync(6000)
    expect(routines.outcomes.get('pricing')?.message).toBe('Stopped. It runs again at its next time.')
    expect(routines.running.has('pricing')).toBe(false)
    expect(routines.routine('pricing')!.lastRunCancelled).toBe(true)
  })

  it('says a gateway without the route can’t stop, and that a deleted routine is gone', async () => {
    const { routines } = scout({ [`GET ${base}?profile=scout`]: () => [clockJob()] })
    await routines.refresh()
    expect(routines.features.stop).toBe(true)
    routines.stop(routines.routines[0]!)
    await vi.waitFor(() => expect(routines.outcomes.get('brief')?.message).toBe('This gateway can’t stop a run. Hermes 0.22.6 and later can.'))
    expect(routines.features.stop).toBe(false)

    let jobs = [clockJob()]
    const { routines: gone } = scout({ [`GET ${base}?profile=scout`]: () => jobs })
    await gone.refresh()
    jobs = []
    gone.stop(gone.routines[0]!)
    await vi.waitFor(() => expect(gone.problem).toBe('That routine is gone: it was deleted on the gateway.'))
  })
})
