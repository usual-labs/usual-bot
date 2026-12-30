/**
 * Reading jobs, schedules in words and as choices, drafts, and the list's calls to the gateway's cron
 * routes.
 */
import { describe, expect, it, vi } from 'vitest'
import { GatewayHTTPFailure } from '@/gateway/http'
import { GatewayRoutines } from '@/model/routines/backend'
import { draftFrom, draftIsComplete, draftUpdates, emptyDraft } from '@/model/routines/draft'
import { deliveryOf, deliveryPlaces, makeRoutine, parseRoutine, routineTitle, soonestRoutines } from '@/model/routines/routine'
import { RoutineList } from '@/model/routines/RoutineList'
import { parseRun, parseStoredMessage } from '@/model/routines/run'
import { RunningRoutines } from '@/model/routines/RunningRoutines'
import { choiceExpression, choiceFrom, makeChoice, plainWords, presetHasTime, schedulePresets } from '@/model/routines/schedule'
import { fakeHTTP, settle } from '../model/fakes'

/** A job shaped like `cron/jobs.py`'s normalised record. */
function job(fields: { id?: string; name?: string; state?: string; enabled?: boolean; next?: string | null; lastStatus?: string | null; lastError?: string } = {}) {
  return {
    id: fields.id ?? 'a1b2c3d4e5f6',
    name: fields.name ?? 'Morning brief',
    prompt: 'Summarise my inbox',
    schedule: { kind: 'cron', expr: '0 8 * * 1-5', display: '0 8 * * 1-5' },
    schedule_display: 'weekdays at 8am',
    enabled: fields.enabled ?? true,
    state: fields.state ?? 'scheduled',
    next_run_at: fields.next === undefined ? '2026-10-24T08:00:00+02:00' : fields.next,
    last_run_at: '2026-10-23T08:00:03.512345+02:00',
    last_status: fields.lastStatus === undefined ? 'ok' : fields.lastStatus,
    last_error: fields.lastError ?? null,
    deliver: 'bot-chat'
  }
}

const base = '/api/cron/jobs'
const list = (routes: Record<string, (body: unknown) => unknown>) => {
  const http = fakeHTTP(routes)
  return { http, routines: new RoutineList('job-scout', new GatewayRoutines('job-scout', () => http)) }
}

describe('reading jobs', () => {
  it('reads a job', () => {
    const routine = parseRoutine(job())!
    expect(routine.name).toBe('Morning brief')
    expect(routine.schedule).toBe('weekdays at 8am')
    expect(routine.isOn).toBe(true)
    expect(routine.isFinished).toBe(false)
    expect(routine.nextRun).toBe(Date.parse('2026-10-24T06:00:00Z'))
    expect(routine.lastRun).toBe(Date.parse('2026-10-23T06:00:03.512Z'))
    expect(routine.lastRunFailed).toBe(false)
  })

  it('reads paused, finished and failed jobs', () => {
    expect(parseRoutine(job({ state: 'paused', next: null }))!.isOn).toBe(false)
    expect(parseRoutine(job({ enabled: false }))!.isOn).toBe(false)
    expect(parseRoutine(job({ state: 'completed' }))!.isFinished).toBe(true)
    expect(parseRoutine(job({ lastStatus: 'error', lastError: 'boom' }))).toMatchObject({ lastRunFailed: true, lastError: 'boom' })
    expect(parseRoutine({ name: 'no id' })).toBeNull()
  })

  it('keeps a result that wasn’t posted apart from a failed run', () => {
    const routine = parseRoutine({ ...job(), last_delivery_error: 'Telegram said 403' })!
    expect(routine.lastRunFailed).toBe(false)
    expect(routine.deliveryError).toBe('Telegram said 403')
  })

  it('edits a one-off by its time', () => {
    const routine = parseRoutine({ ...job(), schedule: { kind: 'once', run_at: '2026-11-02T09:00:00', display: 'once at 2026-11-02 09:00' }, schedule_display: '' })!
    expect(routine.scheduleText).toBe('2026-11-02T09:00:00')
  })

  it('drops the Bot’s own tag from a title, and keeps another Bot’s', () => {
    const named = (name: string) => routineTitle(makeRoutine({ id: '1', name, schedule: '', isOn: true }), 'ops')
    expect(named('[bot:ops] Health check')).toBe('Health check')
    expect(named('[BOT:OPS] Health check')).toBe('Health check')
    expect(named('[bot:forge] Health check')).toBe('[bot:forge] Health check')
    expect(named('[bot:ops]')).toBe('[bot:ops]')
  })

  it('puts the soonest switched-on routines first', () => {
    const routines = [
      makeRoutine({ id: 'late', name: 'Late', schedule: '', isOn: true, nextRun: 3000 }),
      makeRoutine({ id: 'off', name: 'Off', schedule: '', isOn: false, nextRun: 1000 }),
      makeRoutine({ id: 'done', name: 'Done', schedule: '', isOn: true, isFinished: true, nextRun: 1000 }),
      makeRoutine({ id: 'soon', name: 'Soon', schedule: '', isOn: true, nextRun: 2000 }),
      makeRoutine({ id: 'never', name: 'Never', schedule: '', isOn: true })
    ]
    expect(soonestRoutines(routines).map((routine) => routine.id)).toEqual(['soon', 'late'])
  })
})

describe('schedules', () => {
  it('puts cron and intervals in plain words', () => {
    const words = (text: string) => plainWords(text, 'en-US').replaceAll(' ', ' ')
    expect(words('0 9 * * *')).toBe('Every day at 9:00 AM')
    expect(words('30 8 * * 1-5')).toBe('Weekdays at 8:30 AM')
    expect(words('0 9 * * 1')).toBe('Every Monday at 9:00 AM')
    expect(words('0 18 * * SUN')).toBe('Every Sunday at 6:00 PM')
    expect(words('0 3 1 * *')).toBe('Monthly on the 1st at 3:00 AM')
    expect(words('0 * * * *')).toBe('Every hour')
    expect(words('*/15 * * * *')).toBe('Every 15 minutes')
    expect(words('every 120m')).toBe('Every 2 hours')
    expect(words('every 1440m')).toBe('Every day')
    expect(words('every 45m')).toBe('Every 45 minutes')
    expect(words('every monday 9am')).toBe('Every monday 9am')
    expect(words('0 9 1-7 * 1')).toBe('0 9 1-7 * 1')
    expect(words('30 12,19 * * *')).toBe('Every day at 12:30 PM and 7:30 PM')
    expect(words('0 8,12,18 * * 1-5')).toBe('Weekdays at 8:00 AM, 12:00 PM and 6:00 PM')
    expect(words('5 9-23 * * *')).toBe('Every hour, 9:05 AM–11:05 PM')
    expect(words('*/30 7-23 * * *')).toBe('Every 30 minutes, 7:00 AM–11:30 PM')
    expect(words('0 8-19/3 * * mon-fri')).toBe('Every 3 hours on weekdays, 8:00 AM–5:00 PM')
    expect(words('*/15 * * * 1')).toBe('Every 15 minutes on Monday')
    expect(words('10 10-20/2 18-20 11 *')).toBe('10 10-20/2 18-20 11 *')
    expect(words('*/20 */2 * * *')).toBe('*/20 */2 * * *')
  })

  it('round-trips every preset', () => {
    for (const preset of schedulePresets.filter((item) => item !== 'custom')) {
      const expression = choiceExpression(makeChoice(preset, 7, 45, 4))!
      const read = choiceFrom(expression)
      expect(read.preset).toBe(preset)
      if (presetHasTime(preset)) expect([read.hour, read.minute]).toEqual([7, 45])
      if (preset === 'weekly') expect(read.weekday).toBe(4)
    }
    expect(choiceFrom('every monday 9am').preset).toBe('custom')
    expect(choiceFrom('0 9 * * 7').weekday).toBe(0)
    expect(choiceExpression(makeChoice('custom'))).toBeNull()
  })
})

describe('drafts', () => {
  it('reads where results go', () => {
    expect(deliveryOf('bot-chat', 'ops')).toEqual({ kind: 'thisChat' })
    expect(deliveryOf('bot-chat:ops', 'ops')).toEqual({ kind: 'thisChat' })
    expect(deliveryOf('local', 'ops')).toEqual({ kind: 'pastRunsOnly' })
    expect(deliveryOf('', 'ops')).toEqual({ kind: 'pastRunsOnly' })
    expect(deliveryOf('telegram:-100', 'ops')).toEqual({ kind: 'elsewhere', raw: 'telegram:-100' })
    expect(deliveryPlaces('telegram:-100,discord', 'ops')).toBe('Telegram and Discord')
    expect(deliveryPlaces('bot-chat:forge', 'ops')).toBe('forge\'s chat')
  })

  it('sends only what changed', () => {
    const routine = parseRoutine(job())!
    const draft = draftFrom(routine, 'job-scout')
    expect(draftUpdates(draft, routine, 'job-scout')).toEqual({})
    expect(draftUpdates({ ...draft, name: 'Inbox', delivery: { kind: 'pastRunsOnly' } }, routine, 'job-scout')).toEqual({ name: 'Inbox', deliver: 'local' })
  })

  it('needs something to do and a time, unless it runs a script', () => {
    expect(emptyDraft().delivery).toEqual({ kind: 'thisChat' })
    expect(draftIsComplete({ ...emptyDraft(), prompt: 'Hi', schedule: '' })).toBe(false)
    expect(draftIsComplete({ ...emptyDraft(), prompt: 'Hi', schedule: 'every 2h' })).toBe(true)
    const script = makeRoutine({ id: 's', name: 'S', schedule: 'every 2h', isOn: true, worksWithoutPrompt: true })
    expect(draftIsComplete({ ...emptyDraft(), schedule: 'every 2h' }, script)).toBe(true)
  })
})

describe('the routine list', () => {
  it('loads the profile’s jobs', async () => {
    const { http, routines } = list({ [`GET ${base}?profile=job-scout`]: () => [job(), job({ id: 'b', name: 'Weekly recap' })] })
    await routines.refresh()
    expect(routines.phase).toBe('ready')
    expect(routines.routines.map((routine) => routine.name)).toEqual(['Morning brief', 'Weekly recap'])
    expect(http.calls).toEqual([`GET ${base}?profile=job-scout`])
  })

  it('pauses at once, and moves back and says why when the gateway refuses', async () => {
    const { http, routines } = list({
      [`GET ${base}?profile=job-scout`]: () => [job()],
      [`POST ${base}/a1b2c3d4e5f6/pause?profile=job-scout`]: () => {
        throw new GatewayHTTPFailure(404, 'Job not found', { detail: 'Job not found' })
      }
    })
    await routines.refresh()
    routines.setOn(false, routines.routines[0]!)
    expect(routines.routines[0]!.isOn).toBe(false)
    await vi.waitFor(() => expect(routines.routines[0]!.isOn).toBe(true))
    expect(routines.problem).toContain('Job not found')
    expect(http.calls[1]).toBe(`POST ${base}/a1b2c3d4e5f6/pause?profile=job-scout`)
  })

  it('creates a routine that posts in this chat by default', async () => {
    let sent: unknown = null
    const { routines } = list({
      [`POST ${base}?profile=job-scout`]: (body) => {
        sent = body
        return job({ id: 'new' })
      },
      [`GET ${base}?profile=job-scout`]: () => [job({ id: 'new' })]
    })
    routines.deviceTimeZone = 'Europe/Berlin'
    const created = await routines.create({ ...emptyDraft(), prompt: 'Summarise my inbox', schedule: '0 8 * * 1-5' })
    expect(created?.id).toBe('new')
    expect(sent).toEqual({ name: '', prompt: 'Summarise my inbox', schedule: '0 8 * * 1-5', deliver: 'bot-chat:job-scout', timezone: 'Europe/Berlin' })
    expect(routines.routines.map((routine) => routine.id)).toEqual(['new'])
  })

  it('saves only the changes, and nothing when nothing changed', async () => {
    let sent: unknown = null
    const { http, routines } = list({
      [`GET ${base}?profile=job-scout`]: () => [job()],
      [`PUT ${base}/a1b2c3d4e5f6?profile=job-scout`]: (body) => {
        sent = body
        return job({ name: 'Inbox' })
      }
    })
    await routines.refresh()
    const routine = routines.routines[0]!
    await routines.save(draftFrom(routine, 'job-scout'), routine)
    expect(http.calls).toHaveLength(1)
    await routines.save({ ...draftFrom(routine, 'job-scout'), name: 'Inbox' }, routine)
    expect(sent).toEqual({ updates: { name: 'Inbox' } })
    expect(routines.routines[0]!.name).toBe('Inbox')
  })

  it('deletes', async () => {
    const { http, routines } = list({ [`GET ${base}?profile=job-scout`]: () => [job()], [`DELETE ${base}/a1b2c3d4e5f6?profile=job-scout`]: () => ({ ok: true }) })
    await routines.refresh()
    await routines.delete(routines.routines[0]!)
    expect(http.calls[1]).toBe(`DELETE ${base}/a1b2c3d4e5f6?profile=job-scout`)
    expect(routines.routines).toEqual([])
  })

  it('runs now, and says how it went', async () => {
    const { routines } = list({
      [`GET ${base}?profile=job-scout`]: () => [job()],
      [`POST ${base}/a1b2c3d4e5f6/trigger?profile=job-scout`]: () => job({ lastStatus: 'error', lastError: 'Provider timed out' })
    })
    await routines.refresh()
    const told = vi.fn()
    routines.onRunsChanged = told
    routines.runNow(routines.routines[0]!)
    expect([...routines.running]).toEqual(['a1b2c3d4e5f6'])
    await vi.waitFor(() => expect(routines.running.size).toBe(0))
    expect(routines.outcomes.get('a1b2c3d4e5f6')).toEqual({ succeeded: false, message: 'It failed: Provider timed out' })
    expect(told).toHaveBeenCalledTimes(2)
  })

  it('says when a routine is already running', async () => {
    const { routines } = list({
      [`GET ${base}?profile=job-scout`]: () => [job()],
      [`POST ${base}/a1b2c3d4e5f6/trigger?profile=job-scout`]: () => {
        throw new GatewayHTTPFailure(409, 'Job is already running or was claimed by another scheduler', null)
      }
    })
    await routines.refresh()
    routines.runNow(routines.routines[0]!)
    await vi.waitFor(() => expect(routines.outcomes.get('a1b2c3d4e5f6')?.message).toBe('It’s already running. Check Runs soon.'))
  })

  it('reads past runs and what was said in them', async () => {
    const runs = {
      runs: [
        { id: 'cron_a1_20261023_080003', source: 'cron', started_at: 1_792_735_203, ended_at: 1_792_735_260, end_reason: 'cron_complete', preview: 'All clear' },
        { id: 'local-9', source: 'cron', started_at: 1_792_800_000, ended_at: null, is_active: true },
        { id: 'cron_output:a1:2026-10-22_08-00-00', source: 'cron_output', started_at: 1_792_648_800, title: 'FAILED · exit 1', preview: 'exit 1' }
      ],
      limit: 30
    }
    const messages = {
      messages: [
        { role: 'user', content: 'Summarise my inbox', timestamp: 1 },
        { role: 'tool', content: '{}', tool_name: 'search_mail' },
        { role: 'user', content: '[System: retry]', display_kind: 'hidden' },
        { role: 'assistant', content: 'Two emails need you.' }
      ]
    }
    const { http, routines } = list({
      [`GET ${base}?profile=job-scout`]: () => [job()],
      [`GET ${base}/a1b2c3d4e5f6/runs?profile=job-scout&limit=30`]: () => runs,
      [`GET /api/sessions/cron_a1_20261023_080003/messages?profile=job-scout&inline_images=false`]: () => messages
    })
    await routines.refresh()
    const found = await routines.runs(routines.routines[0]!)
    expect(found.map((run) => run.status)).toEqual(['finished', 'running', 'failed'])
    expect(found[2]!.isScriptOnly).toBe(true)
    expect(found[0]!.started).toBe(1_792_735_203_000)
    const said = await routines.transcript(found[0]!)
    expect(said.map((message) => message.role)).toEqual(['user', 'tool', 'assistant'])
    expect(said.at(-1)!.text).toBe('Two emails need you.')
    expect(http.calls).toContain(`GET /api/sessions/cron_a1_20261023_080003/messages?profile=job-scout&inline_images=false`)
  })

  it('doesn’t take Hermes’s cron instructions for a run’s preview', () => {
    const row = { id: 'cron_a1', source: 'cron', started_at: 1, ended_at: 2, preview: '[IMPORTANT: You are running as a scheduled cron job.' }
    expect(parseRun(row)!.preview).toBeUndefined()
    expect(parseStoredMessage({ role: 'user', content: 'x', display_kind: 'hidden' })).toBeNull()
  })
})

describe('running routines', () => {
  it('reports the profiles with a live run, only when they change', async () => {
    let jobs: unknown[] = [{ profile: 'ops', live_execution: { pid: 1 } }, { profile: 'forge', live_execution: null }]
    const report = vi.fn()
    let now = 0
    const running = new RunningRoutines(async () => jobs, report, () => now)
    running.readIfDue()
    await settle()
    expect(report).toHaveBeenLastCalledWith(new Set(['ops']))
    // Busy: read again after 15 s, not before.
    now = 10_000
    jobs = []
    running.readIfDue()
    await settle()
    expect(report).toHaveBeenCalledTimes(1)
    now = 16_000
    running.readIfDue()
    await settle()
    expect(report).toHaveBeenLastCalledWith(new Set())
    running.read()
    await settle()
    expect(report).toHaveBeenCalledTimes(2)
  })

  it('forgets everything when the gateway goes', async () => {
    const report = vi.fn()
    const running = new RunningRoutines(async () => [{ profile: 'ops', live_execution: {} }], report)
    running.read()
    await settle()
    running.clear()
    expect(report).toHaveBeenLastCalledWith(new Set())
    expect(running.profiles.size).toBe(0)
  })
})
