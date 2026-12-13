/**
 * Port of HermesKit/Stores/Demo+BringOver.swift: Bring Over in the demo. Two Grok Bot exports,
 * Scout's and Penny's, already added. Sending them plays the main Bot running the importer, then
 * Scout and Penny join with their routines paused. Only Home has a main Bot (`default`); Work shows
 * it missing.
 */
import { DemoRoutines } from '@/demo/profileRoutines'
import { registerDemo } from '@/demo/registry'
import { uuid } from '@/gateway/json'
import { importedProfile } from '@/model/bringOver/bringOverSource'
import { demoBringOver } from '@/model/bringOver/bringingOver'
import { attachmentKind, type Attachment } from '@/model/chat/attachment'
import { shownWithFiles } from '@/model/chat/queuedMessage'
import { makeContact } from '@/model/contact'
import type { GatewayModel } from '@/model/gateway/GatewayModel'
import { profileFeatures } from '@/model/profile/ProfileFeatures'
import { makeRoutine } from '@/model/routines/routine'
import { RoutineList } from '@/model/routines/RoutineList'
import { SkillList } from '@/model/skills/SkillList'

type Step = [pause: number, type: string, payload: Record<string, unknown>]

/** 9 notes, 5 skills, 3 routines on a schedule and one on Slack. */
export const scoutExport = `{"format": "grok-bot-export", "version": 1, "bots": [{
  "name": "Scout", "title": "Lead researcher",
  "instructions": "Find and qualify sales leads. Keep each to three lines: who, why now, next step.",
  "memories": ["The team sells to clinics with 5 to 50 staff", "Leads from referrals close fastest",
    "Skip anyone already in the CRM", "The sales call slot is Tuesday afternoon",
    "Q1 focus is the Benelux"],
  "user_facts": ["Your name is Sam", "You're in Amsterdam (Europe/Amsterdam)",
    "You like short lists, not paragraphs", "You read the digest before 9"],
  "skills": [
    {"name": "Qualify a lead", "description": "When a new lead comes in", "instructions": "Check size, fit and timing."},
    {"name": "Company brief", "description": "Before a call", "instructions": "One paragraph on the company."},
    {"name": "Find the decision maker", "description": "When a lead fits", "instructions": "Name and role."},
    {"name": "Draft an intro", "description": "After qualifying", "instructions": "Three sentences, no jargon."},
    {"name": "Weekly pipeline", "description": "On Fridays", "instructions": "Every open lead by stage."}
  ],
  "routines": [
    {"name": "Morning lead digest", "instruction": "List yesterday's new leads, qualified.",
     "trigger": "schedule", "schedule_cron": "0 8 * * 1-5", "schedule_text": "Weekdays at 8:00",
     "timezone": "Europe/Amsterdam"},
    {"name": "Friday pipeline review", "instruction": "Run Weekly pipeline.",
     "trigger": "schedule", "schedule_cron": "0 16 * * 5", "schedule_text": "Fridays at 16:00",
     "timezone": "Europe/Amsterdam"},
    {"name": "Monthly market scan", "instruction": "Look for new clinics opening in the Benelux.",
     "trigger": "schedule", "schedule_cron": "0 9 1 * *", "schedule_text": "The 1st at 9:00",
     "timezone": "Europe/Amsterdam"},
    {"name": "New lead in #sales", "instruction": "Qualify the lead posted and reply in the thread.",
     "trigger": "slack", "trigger_details": "#sales, messages with a link"}
  ],
  "apps": [{"name": "Web search", "mcp_url": "https://search.example.com/mcp"}]
}]}`

/** 9 notes, 4 skills, 3 routines on a schedule and one on GitHub. */
export const pennyExport = `{"format": "grok-bot-export", "version": 1, "bots": [{
  "name": "Penny", "title": "Bookkeeper",
  "instructions": "Keep the books tidy: invoices, reminders and a weekly cash summary.",
  "memories": ["Invoices go out on the 1st", "Clients pay within 30 days",
    "The accountant wants receipts by the 5th", "VAT is filed every quarter",
    "The bank account ends in 4410"],
  "user_facts": ["Your name is Sam", "You're in Amsterdam (Europe/Amsterdam)",
    "You approve anything over 500 euros", "You prefer euros with no decimals"],
  "skills": [
    {"name": "Draft an invoice", "description": "When work is done", "instructions": "From the hours log."},
    {"name": "Payment reminder", "description": "When an invoice is late", "instructions": "Friendly, short."},
    {"name": "Cash summary", "description": "On Fridays", "instructions": "In, out and what's due."},
    {"name": "Receipt check", "description": "Before the 5th", "instructions": "List what's missing."}
  ],
  "routines": [
    {"name": "Invoice reminders", "instruction": "Remind clients whose invoices are late.",
     "trigger": "schedule", "schedule_cron": "0 9 * * 1", "schedule_text": "Mondays at 9:00",
     "timezone": "Europe/Amsterdam"},
    {"name": "Weekly cash summary", "instruction": "Run Cash summary.",
     "trigger": "schedule", "schedule_cron": "0 17 * * 5", "schedule_text": "Fridays at 17:00",
     "timezone": "Europe/Amsterdam"},
    {"name": "Month-end close", "instruction": "Run Receipt check and list what's left to close.",
     "trigger": "schedule", "schedule_cron": "0 9 28 * *", "schedule_text": "The 28th at 9:00",
     "timezone": "Europe/Amsterdam"},
    {"name": "Pricing change", "instruction": "Update the forecast when the prices change.",
     "trigger": "github", "trigger_details": "pricing.json in the website repository"}
  ],
  "apps": []
}]}`

/** The main Bot's answer once the importer has run. */
const summary = `Scout and Penny are here, each a Bot of its own.

- **What they know about you:** 18 notes.
- **Skills:** 9.
- **Routines:** 6, all paused, so nothing runs twice while Grok Bot still has them.

Two didn’t come over: Scout’s Slack trigger and Penny’s GitHub trigger. Routines here can’t start on those, so I saved their instructions in each Bot’s import notes. Ask me and I’ll help rebuild them.`

/** A Bot as the import leaves it: its routines paused, named as the importer names them. */
const arrivals = [
  {
    name: 'Scout',
    about: 'Finds and qualifies sales leads.',
    skills: ['Qualify a lead', 'Company brief', 'Find the decision maker', 'Draft an intro', 'Weekly pipeline'],
    routines: [
      ['Morning lead digest', '0 8 * * 1-5', 'Weekdays at 8:00'],
      ['Friday pipeline review', '0 16 * * 5', 'Fridays at 16:00'],
      ['Monthly market scan', '0 9 1 * *', 'The 1st at 9:00']
    ]
  },
  {
    name: 'Penny',
    about: 'Keeps the books: invoices, reminders and cash.',
    skills: ['Draft an invoice', 'Payment reminder', 'Cash summary', 'Receipt check'],
    routines: [
      ['Invoice reminders', '0 9 * * 1', 'Mondays at 9:00'],
      ['Weekly cash summary', '0 17 * * 5', 'Fridays at 17:00'],
      ['Month-end close', '0 9 28 * *', 'The 28th at 9:00']
    ]
  }
]

function file(name: string, text: string): Attachment {
  return { id: uuid(), name, data: new Blob([text], { type: 'application/json' }) }
}

demoBringOver.files = [file('Scout.json', scoutExport), file('Penny.json', pennyExport)]

/** Scout and Penny, as the import leaves them. */
export function addDemoArrivals(gateway: GatewayModel) {
  const added = arrivals.filter((arrival) => !gateway.contacts.some((contact) => contact.id === importedProfile(arrival.name)))
  if (added.length === 0) return
  gateway.showDemo((demo) => {
    demo.contacts = [
      ...demo.contacts,
      ...added.map((arrival) => {
        const id = importedProfile(arrival.name)
        return makeContact({
          id,
          name: arrival.name,
          chatId: `demo-home-${id}`,
          details: { profile: id, description: arrival.about, model: 'claude-haiku-5-5', provider: 'anthropic', skillCount: arrival.skills.length }
        })
      })
    ]
  })
}

/** The main Bot takes the files, runs the importer for each Bot, and answers with what came over; then Scout and Penny join, their routines paused. */
demoBringOver.play = (gateway, preview, text, files) => {
  const main = gateway.contacts.find((contact) => contact.id === 'default')
  if (!main) return false
  const thread = gateway.thread(main)
  const refs = files.map((attachment) => ({ kind: attachmentKind(attachment), path: `/home/hermes/shared/${attachment.name}` }))
  thread.state.sendLocally(shownWithFiles(text, refs))
  thread.update()
  const script: Step[] = [[0.4, 'thinking.delta', { text: '(¬‿¬) reading the exports...' }]]
  preview.bots.forEach((bot, index) => {
    const profile = importedProfile(bot.name)
    const source = refs.find((ref) => ref.path.endsWith(`/${bot.file}`))?.path ?? bot.file
    const commands: Array<[string, string]> = [
      [`hermes profile create ${profile} --clone --no-alias`, `Profile '${profile}' created at /home/hermes/.hermes/profiles/${profile}`],
      [`hermes -p ${profile} migrate grok-bot --source ${source} --bot "${bot.name}" --yes`, `Imported ${bot.notes} memories, ${bot.skills} skills and ${bot.routines} routines (paused).`]
    ]
    commands.forEach(([command, output], step) => {
      const id = `demo-bring-over-${index}-${step}`
      script.push([0.6, 'tool.start', { tool_id: id, name: 'terminal', context: command, args: { command } }])
      script.push([1.1, 'tool.complete', { tool_id: id, duration_s: 1.1, result: { output, exit_code: 0 } }])
    })
  })
  const words = summary.split(' ')
  for (let start = 0; start < words.length; start += 6) {
    const piece = words.slice(start, start + 6).join(' ')
    script.push([start === 0 ? 0.8 : 0.12, 'message.delta', { text: start === 0 ? piece : ` ${piece}` }])
  }
  script.push([0.3, 'message.complete', {}])
  thread.playDemoScript(script, (type) => {
    if (type === 'message.complete') queueMicrotask(() => addDemoArrivals(gateway))
  })
  return true
}

// Scout's and Penny's routines and skills, for when they arrive.
registerDemo((model) => {
  const features = profileFeatures(model)
  const lists = features.demo
  if (!lists) return
  const { routines, skills } = lists
  features.demo = {
    ...lists,
    routines: (profile) => {
      const arrival = arrivals.find((item) => importedProfile(item.name) === profile)
      if (!arrival) return routines(profile)
      const list = arrival.routines.map(([name, schedule, scheduleText], index) =>
        makeRoutine({ id: `${profile}-import-${index + 1}`, name: `${arrival.name}: ${name}`, schedule, isOn: false, prompt: 'Imported from Grok Bot.', scheduleText })
      )
      const routineList = new RoutineList(profile, new DemoRoutines(list, {}, []))
      routineList.showDemo(list)
      return routineList
    },
    skills: (profile) => {
      const arrival = arrivals.find((item) => importedProfile(item.name) === profile)
      if (!arrival) return skills(profile)
      const list = new SkillList(profile, () => null)
      list.showDemo(arrival.skills.map((name) => ({ name, description: 'Imported from Grok Bot.', enabled: true })))
      return list
    }
  }
})
