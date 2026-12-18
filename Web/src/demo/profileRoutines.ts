/**
 * Port of HermesKit/Stores/Demo+Routines.swift: routines kept in memory, for the demo. Nothing
 * leaves the page: Run Now waits a moment and adds a made-up run.
 */
import { demoRoutines } from '@/demo/routineData'
import { demoTemplates } from '@/demo/routineTemplates'
import { GatewayHTTPFailure } from '@/gateway/http'
import type { RoutineBackend } from '@/model/routines/backend'
import { isZone } from '@/model/routines/clock'
import { allFeatures, type DeliveryTarget } from '@/model/routines/features'
import { makeRoutine, type Routine } from '@/model/routines/routine'
import { RoutineList } from '@/model/routines/RoutineList'
import type { RoutineRun, RunMessage } from '@/model/routines/run'
import { isOneOffSchedule } from '@/model/routines/schedule'
import { fillTemplate, templateDefaults, templateSchedule } from '@/model/routines/template'
import type { Skill } from '@/model/skills/skill'

/** A past run in the demo, with what was said in it. */
export interface DemoRun {
  run: RoutineRun
  messages: RunMessage[]
}

const notFound = () => new GatewayHTTPFailure(404, 'Job not found', { detail: 'Job not found' })
const text = (value: unknown) => (typeof value === 'string' ? value : undefined)
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))
const iso = (time: number) => new Date(time).toISOString()

/** Roughly what the gateway accepts, so the demo can show its message for the rest. */
function check(schedule: string) {
  const text = schedule.trim().toLowerCase()
  const accepted =
    text.startsWith('every ') ||
    text.startsWith('in ') ||
    text.startsWith('weekdays') ||
    text.split(/\s+/).length === 5 ||
    /^\d+[mhd]$/.test(text) ||
    /^\d{4}-\d{2}-\d{2}/.test(text)
  if (accepted) return
  const message = `Invalid schedule '${schedule}'. Use:\n  - Interval: '30m', 'every 30m', 'every 2h' (recurring)\n  - One-shot delay: 'in 30m', 'in 2h' (fires once)\n  - Weekly/daily: 'every monday 9am', 'weekdays at 9am' (recurring)\n  - Cron: '0 9 * * *' (cron expression)\n  - Timestamp: '2026-02-03T14:00:00' (one-shot at time)`
  throw new GatewayHTTPFailure(400, message, { detail: message })
}

export class DemoRoutines implements RoutineBackend {
  private nextId = 1
  /** Runs going now, and those asked to stop. */
  private live = new Set<string>()
  private cancelled = new Set<string>()

  constructor(
    private routines: Routine[],
    private runsByRoutine: Record<string, DemoRun[]>,
    private readonly installed: Skill[],
    /** How long Run Now takes. */
    private readonly runTime = 4000
  ) {}

  async list() {
    return this.routines.map((routine) => ({ ...routine, isRunningNow: this.live.has(routine.id) || routine.isRunningNow }))
  }

  async features() {
    return allFeatures
  }

  /** Telegram has a home channel; Discord is connected without one. */
  async deliveryTargets(): Promise<DeliveryTarget[]> {
    return [
      { id: 'telegram', name: 'Telegram', hasHome: true },
      { id: 'discord', name: 'Discord', hasHome: false }
    ]
  }

  async cancel(id: string) {
    const routine = this.routines.find((item) => item.id === id)
    if (!routine) throw notFound()
    // One the demo shows running from the start has no Run Now to end it: end it here.
    if (routine.isRunningNow) {
      this.addRun(id, { id: `demo-run-${crypto.randomUUID()}`, started: routine.lastRun ?? Date.now(), status: 'cancelled', reason: 'cancelled on request (Stop)', ended: Date.now(), isScriptOnly: false })
      this.change(id, (item) => ({ ...item, isRunningNow: false, lastRunCancelled: true }))
      return true
    }
    if (!this.live.has(id)) return false
    this.cancelled.add(id)
    return true
  }

  async setOn(on: boolean, id: string) {
    return this.change(id, (routine) => copy(routine, { isOn: on, nextRun: on ? Date.now() + 3_600_000 : undefined }))
  }

  async create(body: Record<string, unknown>) {
    const schedule = text(body.schedule) ?? ''
    check(schedule)
    const prompt = text(body.prompt) ?? ''
    const zone = text(body.timezone)
    const routine = makeRoutine({
      id: `demo-${this.nextId++}`,
      name: text(body.name)?.trim() || prompt.slice(0, 50),
      schedule,
      isOn: true,
      nextRun: Date.now() + 3_600_000,
      prompt,
      deliver: text(body.deliver) ?? 'local',
      timeZone: zone && isZone(zone) ? { kind: 'zone', id: zone } : undefined,
      scheduleKind: isOneOffSchedule(schedule) ? 'once' : undefined
    })
    const created = applyOptions(body, routine)
    this.routines = [...this.routines, created]
    return created
  }

  async update(id: string, updates: Record<string, unknown>) {
    const schedule = text(updates.schedule)
    if (schedule !== undefined) check(schedule)
    const zone = text(updates.timezone)
    return this.change(id, (routine) =>
      applyOptions(updates, {
        ...routine,
        name: text(updates.name) ?? routine.name,
        ...(schedule === undefined ? {} : { schedule, scheduleText: schedule, scheduleKind: isOneOffSchedule(schedule) ? 'once' : undefined }),
        prompt: text(updates.prompt) ?? routine.prompt,
        deliver: text(updates.deliver) ?? routine.deliver,
        timeZone: zone && isZone(zone) ? { kind: 'zone', id: zone } : routine.timeZone
      })
    )
  }

  async delete(id: string) {
    if (!this.routines.some((routine) => routine.id === id)) throw notFound()
    this.routines = this.routines.filter((routine) => routine.id !== id)
    delete this.runsByRoutine[id]
  }

  async trigger(id: string) {
    const routine = this.routines.find((item) => item.id === id)
    if (!routine) throw notFound()
    if (this.live.has(id)) throw new GatewayHTTPFailure(409, 'Job is already running or was claimed by another scheduler', null)
    const started = Date.now()
    this.live.add(id)
    try {
      // In steps, so Stop ends it as Hermes does: at the run's next check.
      for (let step = 0; step < 20 && !this.cancelled.has(id); step++) await sleep(this.runTime / 20)
    } finally {
      this.live.delete(id)
    }
    const runId = `demo-run-${crypto.randomUUID()}`
    if (this.cancelled.delete(id)) {
      this.addRun(id, { id: runId, started, status: 'cancelled', reason: 'cancelled on request (Stop)', ended: Date.now(), isScriptOnly: false })
      return this.change(id, (item) => ({ ...copy(item, { isOn: true, nextRun: item.nextRun, lastRun: started, lastRunFailed: false }), lastRunCancelled: true }))
    }
    if (routine.lastRunBlocked) {
      // Hermes refuses it again before asking the Bot anything: a session with nothing in it.
      this.addRun(id, { id: runId, started, status: 'didNotRun', ended: started, isScriptOnly: false })
      return this.change(id, (item) => copy(item, { isOn: true, nextRun: item.nextRun, lastRun: started }))
    }
    const reply = `Ran “${routine.name}” just now. Everything looks as it should, and nothing needs you.`
    this.addRun(id, { id: runId, started, status: 'finished', preview: reply, isScriptOnly: false, ended: Date.now() }, [
      { role: 'user', text: routine.prompt.trim() || routine.name },
      { role: 'assistant', text: reply }
    ])
    return this.change(id, (item) => copy(item, { isOn: true, nextRun: item.nextRun, lastRun: started, lastRunFailed: false }))
  }

  private addRun(id: string, run: RoutineRun, messages: RunMessage[] = []) {
    this.runsByRoutine[id] = [{ run, messages }, ...(this.runsByRoutine[id] ?? [])]
  }

  async runs(id: string) {
    return (this.runsByRoutine[id] ?? []).map((item) => item.run)
  }

  async messages(runId: string) {
    return Object.values(this.runsByRoutine)
      .flat()
      .find((item) => item.run.id === runId)?.messages ?? []
  }

  async templates() {
    return demoTemplates.map((item) => item.template)
  }

  async createFromTemplate(key: string, values: Record<string, string>) {
    const demo = demoTemplates.find((item) => item.template.key === key)
    if (!demo) throw new GatewayHTTPFailure(404, `Unknown blueprint: ${key}`, null)
    const { template } = demo
    // What Hermes's fill_blueprint refuses, in its words.
    for (const field of template.fields) {
      const value = values[field.name] ?? field.defaultValue
      if (value === '' && !field.isOptional) throw new GatewayHTTPFailure(422, `missing required value: ${field.name} (${field.label})`, null)
    }
    const filled = { ...templateDefaults(template), ...values }
    const schedule = templateSchedule(template, filled)
    const prompt = fillTemplate(demo.prompt, filled)
    if (!schedule || prompt === null) throw new GatewayHTTPFailure(422, 'a time is required', null)
    const id = `demo-${this.nextId++}`
    const deliverTo = filled.deliver ?? 'origin'
    const next = Date.now() + 3_600_000
    this.routines = [
      ...this.routines,
      makeRoutine({ id, name: template.title, schedule, isOn: true, nextRun: next, prompt, deliver: deliverTo, worksWithoutPrompt: demo.skills.length > 0 })
    ]
    return {
      id,
      name: template.title,
      prompt,
      schedule: { kind: 'cron', expr: schedule, display: schedule },
      schedule_display: schedule,
      enabled: true,
      state: 'scheduled',
      next_run_at: iso(next),
      deliver: deliverTo,
      skills: demo.skills
    }
  }

  async skills() {
    return this.installed
  }

  private change(id: string, transform: (routine: Routine) => Routine): Routine {
    const index = this.routines.findIndex((routine) => routine.id === id)
    if (index < 0) throw notFound()
    const changed = transform(this.routines[index]!)
    this.routines = this.routines.map((routine, at) => (at === index ? changed : routine))
    return changed
  }
}

/** A routine changed by a run or a switch. A run that worked clears what the last one said. */
function copy(routine: Routine, change: { isOn: boolean; nextRun: number | undefined; lastRun?: number; lastRunFailed?: boolean }): Routine {
  const changed: Routine = {
    ...routine,
    isOn: change.isOn,
    nextRun: change.nextRun,
    lastRun: change.lastRun ?? routine.lastRun,
    lastRunFailed: change.lastRunFailed ?? routine.lastRunFailed,
    lastRunCancelled: false
  }
  return change.lastRunFailed === false ? { ...changed, lastError: undefined, lastRunBlocked: false } : changed
}

/** The options as the gateway would store them: `repeat`, `context_from`, `catch_up`. */
function applyOptions(fields: Record<string, unknown>, routine: Routine): Routine {
  const changed = { ...routine }
  if ('repeat' in fields) {
    const value = fields.repeat
    const times = typeof value === 'number' ? value : typeof value === 'object' && value !== null ? (value as { times?: unknown }).times : null
    changed.repeatTimes = typeof times === 'number' && times > 0 ? times : undefined
  }
  if (Array.isArray(fields.context_from)) {
    const names = fields.context_from.filter((name): name is string => typeof name === 'string')
    changed.continuity = names.some((name) => name.toLowerCase() === 'self')
    changed.contextFrom = names.filter((name) => name.toLowerCase() !== 'self')
  }
  if ('catch_up' in fields) changed.catchUp = typeof fields.catch_up === 'boolean' ? fields.catch_up : undefined
  return changed
}

/** The routines each demo Bot has: Ops and Atlas have some, with past runs. */
export function demoRoutineList(profile: string, now: number, skills: Skill[]): RoutineList {
  const { routines, runs } = demoRoutines(profile, now)
  const list = new RoutineList(profile, new DemoRoutines(routines, runs, skills))
  list.showDemo(routines)
  return list
}
