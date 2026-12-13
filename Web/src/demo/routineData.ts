/**
 * Port of the data half of HermesKit/Stores/Demo+Routines.swift (`DemoRoutines.list(for:)`): the
 * routines each demo Bot has, with their past runs. Tutor's paused routines belong to Pause a Bot,
 * which the web doesn't have, so Tutor has none here.
 */
import type { DemoRun } from '@/demo/profileRoutines'
import { makeRoutine, type Routine } from '@/model/routines/routine'

/** Hermes's words for a skill that's installed but not set up (`scheduler_preflight.py`). */
const calendarNotReady =
  "attached skill 'google-workspace' is not ready: missing env $GOOGLE_CLIENT_SECRET. Provide the missing prerequisites or detach the skill from this job."

function run(id: string, started: number, prompt: string, reply: string): DemoRun {
  return {
    // A minute or two, as a run that reads a few pages takes.
    run: { id, started, status: 'finished', preview: reply, isScriptOnly: false, ended: started + (40 + (reply.length % 90)) * 1000 },
    messages: [
      { role: 'user', text: prompt },
      { role: 'assistant', text: reply }
    ]
  }
}

/** Ops and Atlas have routines, with past runs; the other Bots have none. */
export function demoRoutines(profile: string, now: number): { routines: Routine[]; runs: Record<string, DemoRun[]> } {
  const hours = (count: number) => now + count * 3_600_000
  const minutes = (count: number) => now + count * 60_000
  if (profile === 'ops') {
    const ask = 'Check CPU, memory and disk on all three servers.'
    const restore = 'Restore last night’s database backup to the scratch server.'
    const queue = 'Look at the deploy queue.'
    return {
      routines: [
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
        // Set up in Hermes on the gateway's clock, so its time says which clock that is.
        makeRoutine({
          id: 'costs',
          name: 'Weekly cost report',
          schedule: '0 9 * * 1',
          isOn: true,
          nextRun: hours(3 * 24),
          prompt: 'Compare this week’s cloud costs with last week’s and list anything that grew.',
          deliver: 'telegram:-100123456',
          timeZone: { kind: 'zone', id: 'UTC' }
        }),
        makeRoutine({ id: 'certs', name: 'Renew staging certificates', schedule: '0 3 1 * *', isOn: false, prompt: 'Renew the staging TLS certificates and restart the proxy.' }),
        // Running as the demo opens, so Stop has something to stop; it skips runs missed while the
        // gateway was off, and each run sees what the last one said.
        makeRoutine({
          id: 'deploys',
          name: 'Watch the deploy queue',
          schedule: 'every 30m',
          isOn: true,
          nextRun: minutes(27),
          lastRun: minutes(-3),
          prompt: 'Look at the deploy queue. Tell me only about deploys that are new since last time.',
          deliver: 'bot-chat:ops',
          continuity: true,
          catchUp: false,
          isRunningNow: true,
          scheduleKind: 'interval'
        })
      ],
      runs: {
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
          run('backups-1', hours(-41), restore, 'Restored 2.3 GB in 4 minutes. All 48 tables open and the row counts match production.'),
          {
            run: { id: 'backups-0', started: hours(-65), status: 'cancelled', reason: 'cancelled on request (Stop)', ended: hours(-65) + 412_000, isScriptOnly: false },
            messages: [
              { role: 'user', text: restore },
              { role: 'assistant', text: 'Copying the backup to the scratch server…' }
            ]
          }
        ],
        deploys: [
          run('deploys-2', minutes(-33), queue, 'One new deploy since last time: **api 2.14.1** went out at 10:12 and its checks passed.'),
          run('deploys-1', minutes(-63), queue, 'Nothing new in the queue since last time.')
        ]
      }
    }
  }
  if (profile === 'atlas') {
    const papers = 'Find new papers on vector search from the last day.'
    const meetings = 'List today’s meetings and what I should read before each one.'
    return {
      routines: [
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
          prompt: 'Find new papers on vector search from the last day and summarise the useful ones.',
          deliver: 'inbox'
        }),
        makeRoutine({ id: 'reading', name: 'Export reading list', schedule: '0 18 * * 5', isOn: true, nextRun: hours(4 * 24), lastRun: hours(-3 * 24), worksWithoutPrompt: true }),
        // Its skill is installed but not set up, so Hermes refuses each run before it starts.
        makeRoutine({
          id: 'calendar',
          name: 'Morning calendar',
          schedule: '0 7 * * 1-5',
          isOn: true,
          nextRun: hours(18),
          lastRun: hours(-6),
          prompt: meetings,
          deliver: 'bot-chat:atlas',
          lastError: calendarNotReady,
          worksWithoutPrompt: true,
          lastRunBlocked: true
        }),
        // Stops for good after its fifth run.
        makeRoutine({
          id: 'tickets',
          name: 'Conference ticket watch',
          schedule: '0 12 * * *',
          isOn: true,
          nextRun: hours(2),
          lastRun: hours(-22),
          prompt: 'Check whether early-bird tickets for VectorConf are on sale yet.',
          deliver: 'bot-chat:atlas',
          repeatTimes: 5,
          repeatCompleted: 2
        }),
        // A one-off reminder, set with Once, in…
        makeRoutine({
          id: 'invoice',
          name: 'Remind me to send the invoice',
          schedule: 'once in 3h',
          isOn: true,
          nextRun: hours(3),
          prompt: 'Remind me to send this month’s invoice to Northwind.',
          deliver: 'bot-chat:atlas',
          scheduleText: 'in 3h',
          repeatTimes: 1,
          scheduleKind: 'once'
        })
      ],
      runs: {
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
            papers,
            'Two worth reading:\n\n1. **Faster HNSW rebuilds**: cuts index rebuild time by half.\n2. **Filtered search without a second index**: fits how we filter by team.'
          ),
          run('papers-0', hours(-28), papers, 'Nothing new worth your time today. One survey of quantization methods, but it covers what we already use.')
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
        ],
        calendar: [
          { run: { id: 'calendar-2', started: hours(-6), status: 'didNotRun', isScriptOnly: false }, messages: [] },
          run('calendar-1', hours(-30), meetings, 'Three meetings today. Before the 10:00 roadmap review, skim **Q1 priorities.md**; the other two need nothing.')
        ]
      }
    }
  }
  return { routines: [], runs: {} }
}
