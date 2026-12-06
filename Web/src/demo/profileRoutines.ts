/**
 * Port of HermesKit/Stores/Demo+Routines.swift and Demo+RoutineTemplates.swift: routines kept in
 * memory, for the demo. Nothing leaves the page: Run Now waits a moment and adds a made-up run.
 */
import { GatewayHTTPFailure } from '@/gateway/http'
import type { RoutineBackend } from '@/model/routines/backend'
import { makeRoutine, type Routine } from '@/model/routines/routine'
import { RoutineList } from '@/model/routines/RoutineList'
import type { RoutineRun, RunMessage } from '@/model/routines/run'
import { fillTemplate, makeField, type RoutineTemplate, templateDefaults, templateSchedule } from '@/model/routines/template'
import type { Skill } from '@/model/skills/skill'

/** A past run in the demo, with what was said in it. */
interface DemoRun {
  run: RoutineRun
  messages: RunMessage[]
}

/** A template in the demo, with the prompt and skills Hermes would keep to itself. */
interface DemoTemplate {
  template: RoutineTemplate
  prompt: string
  skills: string[]
}

const time = (value: string) => makeField({ name: 'time', kind: 'time', label: 'What time?', defaultValue: value, help: '24h local time, e.g. 08:00' })
const deliver = makeField({ name: 'deliver', kind: 'choice', label: 'Where to deliver?', defaultValue: 'origin', options: ['origin', 'local', 'telegram'], isStrict: false })

/** Three of Hermes's built-in kinds: one with a skill the demo Bots lack, one with a skill they have, and one with none. */
export const demoTemplates: DemoTemplate[] = [
  {
    template: {
      key: 'morning-brief',
      title: 'Morning briefing',
      summary: 'A short daily briefing: today’s calendar, the weather, and anything urgent waiting on you.',
      category: 'daily',
      fields: [time('08:00'), deliver],
      scheduleTemplate: '{minute} {hour} * * *'
    },
    prompt:
      'Produce a concise morning briefing for the user: today’s calendar events, the local weather, and any urgent items. Keep it short and scannable.',
    skills: ['google-workspace']
  },
  {
    template: {
      key: 'price-watch',
      title: 'Price watch',
      summary: 'Watch a product, flight or listing and hear when the price drops or it’s back in stock.',
      category: 'general',
      fields: [
        makeField({ name: 'item', kind: 'text', label: 'What exactly to watch?', help: 'A link or a precise description: variant, dates, seller' }),
        makeField({
          name: 'condition',
          kind: 'text',
          label: 'Alert me when…',
          defaultValue: 'the all-in price drops below my target',
          help: 'A price to beat (say the currency), or back in stock'
        }),
        makeField({ name: 'interval_h', kind: 'choice', label: 'How often?', defaultValue: '6', options: ['1', '3', '6', '12', '24'], help: 'hours between checks' }),
        deliver
      ],
      scheduleTemplate: '0 */{interval_h} * * *'
    },
    prompt:
      'Check this watch: {item}. Alert condition: {condition}. Compare against what you found last time and only speak up when the condition is met; otherwise respond with [SILENT].',
    skills: ['web-research']
  },
  {
    template: {
      key: 'custom-reminder',
      title: 'Custom reminder',
      summary: 'A recurring reminder in your own words, on your schedule.',
      category: 'general',
      fields: [
        makeField({ name: 'what', kind: 'text', label: 'Remind me to…', defaultValue: 'take a break and stretch' }),
        time('14:00'),
        makeField({ name: 'recurrence', kind: 'days', label: 'Repeat on', defaultValue: 'everyday', options: ['everyday', 'weekdays', 'weekends'] }),
        deliver
      ],
      scheduleTemplate: '{minute} {hour} * * {dow}'
    },
    prompt: 'Remind the user: {what}',
    skills: []
  }
]

const notFound = () => new GatewayHTTPFailure(404, 'Job not found', { detail: 'Job not found' })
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

  constructor(
    private routines: Routine[],
    private runsByRoutine: Record<string, DemoRun[]>,
    private readonly installed: Skill[],
    /** How long Run Now takes. */
    private readonly runTime = 4000
  ) {}

  async list() {
    return this.routines
  }

  async setOn(on: boolean, id: string) {
    return this.change(id, (routine) => ({ ...routine, isOn: on, nextRun: on ? Date.now() + 3_600_000 : undefined }))
  }

  async create(body: Record<string, string>) {
    const schedule = body.schedule ?? ''
    check(schedule)
    const prompt = body.prompt ?? ''
    const routine = makeRoutine({
      id: `demo-${this.nextId++}`,
      name: body.name?.trim() || prompt.slice(0, 50),
      schedule,
      isOn: true,
      nextRun: Date.now() + 3_600_000,
      prompt,
      deliver: body.deliver ?? 'local'
    })
    this.routines = [...this.routines, routine]
    return routine
  }

  async update(id: string, updates: Record<string, string>) {
    if (updates.schedule !== undefined) check(updates.schedule)
    return this.change(id, (routine) => ({
      ...routine,
      name: updates.name ?? routine.name,
      schedule: updates.schedule ?? routine.schedule,
      scheduleText: updates.schedule ?? routine.scheduleText,
      prompt: updates.prompt ?? routine.prompt,
      deliver: updates.deliver ?? routine.deliver
    }))
  }

  async delete(id: string) {
    if (!this.routines.some((routine) => routine.id === id)) throw notFound()
    this.routines = this.routines.filter((routine) => routine.id !== id)
    delete this.runsByRoutine[id]
  }

  async trigger(id: string) {
    const routine = this.routines.find((item) => item.id === id)
    if (!routine) throw notFound()
    const started = Date.now()
    await sleep(this.runTime)
    const reply = `Ran “${routine.name}” just now. Everything looks as it should, and nothing needs you.`
    const run: DemoRun = {
      run: { id: `demo-run-${started}`, started, status: 'finished', preview: reply, isScriptOnly: false },
      messages: [
        { role: 'user', text: routine.prompt.trim() || routine.name },
        { role: 'assistant', text: reply }
      ]
    }
    this.runsByRoutine[id] = [run, ...(this.runsByRoutine[id] ?? [])]
    return this.change(id, (item) => ({ ...item, isOn: true, lastRun: started, lastRunFailed: false, lastError: undefined }))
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

function run(id: string, started: number, prompt: string, reply: string): DemoRun {
  return {
    run: { id, started, status: 'finished', preview: reply, isScriptOnly: false },
    messages: [
      { role: 'user', text: prompt },
      { role: 'assistant', text: reply }
    ]
  }
}

/** The routines each demo Bot has: Ops and Atlas have some, with past runs. */
export function demoRoutineList(profile: string, now: number, skills: Skill[]): RoutineList {
  const hours = (count: number) => now + count * 3_600_000
  let routines: Routine[] = []
  let runs: Record<string, DemoRun[]> = {}
  if (profile === 'ops') {
    routines = [
      makeRoutine({
        id: 'health',
        name: 'Morning health check',
        schedule: '0 8 * * *',
        isOn: true,
        nextRun: hours(9),
        lastRun: hours(-15),
        prompt: 'Check CPU, memory and disk on all three servers. Tell me only what needs attention.',
        deliver: 'bot-chat:ops'
      }),
      makeRoutine({
        id: 'backups',
        name: 'Verify last night’s backups',
        schedule: '0 6 * * *',
        isOn: true,
        nextRun: hours(7),
        lastRun: hours(-17),
        lastRunFailed: true,
        prompt: 'Restore last night’s database backup to the scratch server and check it opens.',
        deliver: 'local',
        lastError: 'The scratch server didn’t answer on port 5432 within 60 seconds.'
      }),
      makeRoutine({
        id: 'costs',
        name: 'Weekly cost report',
        schedule: '0 9 * * 1',
        isOn: true,
        nextRun: hours(3 * 24),
        prompt: 'Compare this week’s cloud costs with last week’s and list anything that grew.',
        deliver: 'telegram:-100123456'
      }),
      makeRoutine({ id: 'certs', name: 'Renew staging certificates', schedule: '0 3 1 * *', isOn: false, prompt: 'Renew the staging TLS certificates and restart the proxy.' })
    ]
    const ask = 'Check CPU, memory and disk on all three servers.'
    const restore = 'Restore last night’s database backup to the scratch server.'
    runs = {
      health: [
        run(
          'health-2',
          hours(-15),
          ask,
          'All three servers are healthy.\n\n- **web-1**: CPU 12%, disk 41%\n- **web-2**: CPU 9%, disk 38%\n- **db-1**: CPU 22%, disk 67%\n\nNothing needs you today.'
        ),
        run('health-1', hours(-39), ask, '**db-1** is at 81% disk. The oldest WAL archives can go; say the word and I’ll clear them.')
      ],
      backups: [
        {
          run: { id: 'backups-2', started: hours(-17), status: 'failed', preview: 'The scratch server didn’t answer on port 5432 within 60 seconds.', isScriptOnly: false },
          messages: [
            { role: 'user', text: restore },
            { role: 'assistant', text: 'I couldn’t finish: the scratch server didn’t answer on port 5432 within 60 seconds.' }
          ]
        },
        run('backups-1', hours(-41), restore, 'Restored 2.3 GB in 4 minutes. All 48 tables open and the row counts match production.')
      ]
    }
  } else if (profile === 'atlas') {
    routines = [
      makeRoutine({
        id: 'pricing',
        name: 'Competitor pricing watch',
        schedule: '0 9 * * 1-5',
        isOn: true,
        nextRun: hours(14),
        lastRun: hours(-10),
        prompt: 'Check the three competitors’ pricing pages and tell me what changed since yesterday.',
        deliver: 'bot-chat:atlas'
      }),
      makeRoutine({
        id: 'papers',
        name: 'New papers on vector search',
        schedule: 'every 1440m',
        isOn: true,
        nextRun: hours(20),
        lastRun: hours(-4),
        prompt: 'Find new papers on vector search from the last day and summarise the useful ones.'
      }),
      makeRoutine({ id: 'reading', name: 'Export reading list', schedule: '0 18 * * 5', isOn: true, nextRun: hours(4 * 24), lastRun: hours(-3 * 24), worksWithoutPrompt: true })
    ]
    runs = {
      pricing: [
        run(
          'pricing-1',
          hours(-10),
          'Check the three competitors’ pricing pages.',
          'Nobody changed their pricing since yesterday. Turbopuffer still has the lowest price at our size.'
        )
      ],
      papers: [
        run(
          'papers-1',
          hours(-4),
          'Find new papers on vector search from the last day.',
          'Two worth reading:\n\n1. **Faster HNSW rebuilds**: cuts index rebuild time by half.\n2. **Filtered search without a second index**: fits how we filter by team.'
        )
      ],
      reading: [
        {
          run: {
            id: 'cron_output:reading:2026-10-30_18-00-00',
            started: hours(-3 * 24),
            status: 'finished',
            preview: 'Exported 14 saved articles to reading-list.md (3 new this week).',
            isScriptOnly: true
          },
          messages: []
        }
      ]
    }
  }
  const list = new RoutineList(profile, new DemoRoutines(routines, runs, skills))
  list.showDemo(routines)
  return list
}
