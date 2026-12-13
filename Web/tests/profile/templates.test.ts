/** Port of RoutineTemplateTests.swift and SkillListTests.swift: templates, the routines made from them, and a Bot's skills. */
import { describe, expect, it, vi } from 'vitest'
import { GatewayHTTPFailure } from '@/gateway/http'
import { GatewayRoutines } from '@/model/routines/backend'
import { RoutineList } from '@/model/routines/RoutineList'
import {
  fieldProblem,
  filledValues,
  makeField,
  missingSkills,
  optionTitle,
  parseCatalog,
  type RoutineTemplate,
  templateIsComplete,
  templateQuestions,
  templateSchedule
} from '@/model/routines/template'
import { SkillList } from '@/model/skills/SkillList'
import { DemoRoutines } from '@/demo/profileRoutines'
import { emptyDraft } from '@/model/routines/draft'
import { demoTemplates } from '@/demo/routineTemplates'
import { fakeHTTP } from '../model/fakes'

const blueprints = {
  blueprints: [
    {
      key: 'morning-brief',
      title: 'Morning briefing',
      description: 'A short daily briefing',
      category: 'daily',
      schedule: '{minute} {hour} * * *',
      fields: [
        { name: 'time', type: 'time', label: 'What time?', default: '08:00', help: '24h local time' },
        { name: 'deliver', type: 'enum', label: 'Where to deliver?', default: 'origin', options: ['origin', 'local'], strict: false }
      ]
    },
    {
      key: 'price-watch',
      title: 'Price watch',
      schedule: '0 */{interval_h} * * *',
      fields: [
        { name: 'item', type: 'text', label: 'What to watch?' },
        { name: 'interval_h', type: 'enum', label: 'How often?', default: 6, options: [1, 3, 6] },
        { name: 'note', type: 'text', label: 'Anything else?', optional: true }
      ]
    },
    { key: 'broken', title: 'No schedule' },
    'not a template'
  ]
}

const catalog = parseCatalog(blueprints)
const [brief, watch] = catalog as [RoutineTemplate, RoutineTemplate]

describe('templates', () => {
  it('reads the catalog, skipping what it can’t', () => {
    expect(catalog.map((template) => template.key)).toEqual(['morning-brief', 'price-watch'])
    expect(brief.category).toBe('daily')
    expect(watch.category).toBe('general')
    expect(brief.fields[1]).toMatchObject({ kind: 'choice', isStrict: false, options: ['origin', 'local'] })
    // Plugin templates may give numbers.
    expect(watch.fields[1]).toMatchObject({ defaultValue: '6', options: ['1', '3', '6'] })
    expect(watch.fields[2]!.isOptional).toBe(true)
    expect(() => parseCatalog({ jobs: [] })).toThrow()
  })

  it('asks every field but where results go', () => {
    expect(templateQuestions(brief).map((field) => field.name)).toEqual(['time'])
  })

  it('works out the schedule Hermes will store', () => {
    expect(templateSchedule(brief, { time: '07:30' })).toBe('30 7 * * *')
    expect(templateSchedule(brief, { time: '7:5' })).toBeNull()
    expect(templateSchedule(brief, {})).toBeNull()
    expect(templateSchedule(watch, { interval_h: '3' })).toBe('0 */3 * * *')
    const days: RoutineTemplate = { ...brief, scheduleTemplate: '{minute} {hour} * * {dow}' }
    expect(templateSchedule(days, { time: '14:00', recurrence: 'weekdays' })).toBe('0 14 * * 1-5')
    expect(templateSchedule(days, { time: '14:00', recurrence: 'weekends' })).toBe('0 14 * * 0,6')
    expect(templateSchedule(days, { time: '14:00', day: 'Friday' })).toBe('0 14 * * 5')
    expect(templateSchedule(days, { time: '14:00' })).toBe('0 14 * * *')
    expect(templateSchedule(days, { time: '14:00', recurrence: 'fortnightly' })).toBeNull()
    // A schedule given outright wins.
    expect(templateSchedule(days, { schedule: 'every 2h' })).toBe('every 2h')
    const interval: RoutineTemplate = { ...brief, scheduleTemplate: 'every {interval_min}m' }
    expect(templateSchedule(interval, { interval_min: '0' })).toBeNull()
    expect(templateSchedule(interval, { interval_min: '45' })).toBe('every 45m')
  })

  it('says what’s wrong with a value before sending it', () => {
    const time = makeField({ name: 'time', kind: 'time', label: 'What time?' })
    expect(fieldProblem(time, '')).toBe('Fill this in.')
    expect(fieldProblem(time, '25:00')).toBe('Use a time like 08:00.')
    expect(fieldProblem(time, ' 08:00 ')).toBeNull()
    expect(fieldProblem(watch.fields[1]!, '4')).toBe('Pick one of the choices.')
    expect(fieldProblem(brief.fields[1]!, 'telegram')).toBeNull()
    expect(fieldProblem(watch.fields[2]!, '')).toBeNull()
    expect(templateIsComplete(watch, { item: 'Flights to Lisbon', interval_h: '6' })).toBe(true)
    expect(templateIsComplete(watch, { item: '', interval_h: '6' })).toBe(false)
  })

  it('sends only the template’s fields, trimmed, with the Results choice', () => {
    expect(filledValues(brief, { time: ' 08:00 ', extra: 'x' }, { kind: 'thisChat' }, 'ops')).toEqual({ time: '08:00', deliver: 'bot-chat:ops' })
    expect(filledValues(brief, { time: '08:00' }, { kind: 'pastRunsOnly' }, 'ops')).toEqual({ time: '08:00', deliver: 'local' })
    expect(filledValues(watch, { item: 'Lamp', interval_h: '6', note: '  ' }, { kind: 'thisChat' }, 'ops')).toEqual({ item: 'Lamp', interval_h: '6' })
  })

  it('puts choices in words', () => {
    expect(optionTitle('everyday')).toBe('Every day')
    expect(optionTitle('sunday', 'en-US')).toBe('Sunday')
    expect(optionTitle('origin')).toBe('Origin')
  })

  it('finds the skills a routine asks for that won’t load', () => {
    const installed = [
      { name: 'web-research', description: '', enabled: true },
      { name: 'linkedin-post', description: '', enabled: false }
    ]
    expect(missingSkills({ skills: ['Web-Research', 'linkedin-post', 'google-workspace', ' '] }, installed)).toEqual([
      { name: 'linkedin-post', isOff: true },
      { name: 'google-workspace', isOff: false }
    ])
    expect(missingSkills({ skill: 'google-workspace' }, installed)).toEqual([{ name: 'google-workspace', isOff: false }])
    expect(missingSkills(null, installed)).toEqual([])
  })
})

describe('making a routine from a template', () => {
  const job = { id: 'made', name: 'Morning briefing', schedule_display: '30 7 * * *', enabled: true, state: 'scheduled', deliver: 'bot-chat:ops' }

  it('asks Hermes to fill it in, and says which skills are missing', async () => {
    let sent: unknown = null
    const http = fakeHTTP({
      'POST /api/cron/blueprints/instantiate?profile=ops': (body) => {
        sent = body
        return { ...job, skills: ['google-workspace', 'web-research'] }
      },
      'GET /api/skills?profile=ops': () => [{ name: 'web-research', enabled: true }],
      'GET /api/cron/jobs?profile=ops': () => [job]
    })
    const list = new RoutineList('ops', new GatewayRoutines('ops', () => http))
    const made = await list.createFromTemplate(brief, { time: '07:30' }, { kind: 'thisChat' })
    expect(sent).toEqual({ blueprint: 'morning-brief', values: { time: '07:30', deliver: 'bot-chat:ops' } })
    expect(made.routine.id).toBe('made')
    expect(made.missingSkills).toEqual([{ name: 'google-workspace', isOff: false }])
    expect(list.routines.map((routine) => routine.id)).toEqual(['made'])
  })

  it('doesn’t ask for skills when the routine uses none', async () => {
    const http = fakeHTTP({
      'POST /api/cron/blueprints/instantiate?profile=ops': () => job,
      'GET /api/cron/jobs?profile=ops': () => [job]
    })
    const list = new RoutineList('ops', new GatewayRoutines('ops', () => http))
    expect((await list.createFromTemplate(brief, { time: '07:30' }, { kind: 'thisChat' })).missingSkills).toEqual([])
    expect(http.calls).not.toContain('GET /api/skills?profile=ops')
  })

  it('settles on no templates from a gateway without them, and asks again after a failure', async () => {
    const older = fakeHTTP({})
    const list = new RoutineList('ops', new GatewayRoutines('ops', () => older))
    await list.loadTemplates()
    expect(list.templatePhase).toBe('unavailable')
    await list.loadTemplates()
    expect(older.calls).toEqual(['GET /api/cron/blueprints?profile=ops'])

    let fails = true
    const flaky = fakeHTTP({
      'GET /api/cron/blueprints?profile=ops': () => {
        if (fails) throw new GatewayHTTPFailure(502, 'Bad gateway', null)
        return blueprints
      }
    })
    const again = new RoutineList('ops', new GatewayRoutines('ops', () => flaky))
    await again.loadTemplates()
    expect(again.templatePhase).toBe('unavailable')
    fails = false
    await again.loadTemplates()
    expect(again.templatePhase).toBe('ready')
    expect(again.templates).toHaveLength(2)
  })

  it('runs in the demo without a gateway', async () => {
    vi.useFakeTimers()
    try {
      const demo = new DemoRoutines([], {}, [{ name: 'web-research', description: '', enabled: true }], 10)
      const list = new RoutineList('ops', demo)
      await list.loadTemplates()
      expect(list.templates.map((template) => template.key)).toEqual(demoTemplates.map((item) => item.template.key))
      const reminder = list.templates.find((template) => template.key === 'custom-reminder')!
      const made = await list.createFromTemplate(reminder, { what: 'Stretch', time: '15:00', recurrence: 'weekdays' }, { kind: 'thisChat' })
      expect(made.routine).toMatchObject({ name: 'Custom reminder', schedule: '0 15 * * 1-5', prompt: 'Remind the user: Stretch', deliver: 'bot-chat:ops' })
      const morning = list.templates.find((template) => template.key === 'morning-brief')!
      expect((await list.createFromTemplate(morning, { time: '08:00' }, { kind: 'thisChat' })).missingSkills).toEqual([{ name: 'google-workspace', isOff: false }])
      await expect(list.create({ ...emptyDraft(), prompt: 'Hi', schedule: 'whenever' })).rejects.toThrow(/Invalid schedule/)
      list.runNow(made.routine)
      await vi.advanceTimersByTimeAsync(20)
      expect(list.outcomes.get(made.routine.id)?.succeeded).toBe(true)
      expect((await list.runs(made.routine))[0]!.status).toBe('finished')
    } finally {
      vi.useRealTimers()
    }
  })
})

describe('skills', () => {
  it('loads most used first, and switches one off at once', async () => {
    let sent: unknown = null
    const http = fakeHTTP({
      'GET /api/skills?profile=ops': () => [
        { name: 'b-skill', description: 'B', enabled: true, usage: 2 },
        { name: 'a-skill', description: 'A', enabled: true, usage: 9 },
        { description: 'no name' }
      ],
      'PUT /api/skills/toggle?profile=ops': (body) => {
        sent = body
        return { ok: true }
      }
    })
    const skills = new SkillList('ops', () => http)
    await skills.refresh()
    expect(skills.skills.map((skill) => skill.name)).toEqual(['a-skill', 'b-skill'])
    skills.setEnabled(false, skills.skills[0]!)
    expect(skills.skills[0]!.enabled).toBe(false)
    await vi.waitFor(() => expect(sent).toEqual({ name: 'a-skill', enabled: false, profile: 'ops' }))
  })

  it('moves the switch back and says why when the gateway refuses', async () => {
    const http = fakeHTTP({ 'GET /api/skills?profile=ops': () => [{ name: 'web-research', enabled: true }] })
    const skills = new SkillList('ops', () => http)
    await skills.refresh()
    skills.setEnabled(false, skills.skills[0]!)
    await vi.waitFor(() => expect(skills.skills[0]!.enabled).toBe(true))
    expect(skills.problem).toMatch(/^Couldn’t turn off “web-research”/)
  })

  it('keeps the list it has when a reload fails', async () => {
    let fails = false
    const http = fakeHTTP({
      'GET /api/skills?profile=ops': () => {
        if (fails) throw new GatewayHTTPFailure(500, 'Boom', null)
        return [{ name: 'web-research', enabled: true }]
      }
    })
    const skills = new SkillList('ops', () => http)
    await skills.refresh()
    fails = true
    await skills.refresh()
    expect(skills.phase).toBe('ready')
    expect(skills.skills).toHaveLength(1)
  })
})
