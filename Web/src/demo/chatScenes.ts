/** The demo's short conversations, as the gateway sends a chat's history. All made up. */
import { demoDocuments, demoMedia } from '@/demo/media'
import { demoTrackedLinks } from '@/model/chat/trackedLink'
import type { HistoryMessage } from '@/model/chat/transcriptItem'

type Fields = Partial<Omit<HistoryMessage, 'role' | 'text'>>

const user = (text: string, fields: Fields = {}): HistoryMessage => ({ role: 'user', text, reactions: [], ...fields })
const reply = (text: string, fields: Fields = {}): HistoryMessage => ({ role: 'assistant', text, reactions: [], ...fields })
const tool = (name: string, context: string, fields: Fields = {}): HistoryMessage => ({ role: 'tool', name, context, reactions: [], ...fields })

/** Spreads a scripted chat's messages evenly between two times (ms), as the gateway dates them. */
export function dated(messages: HistoryMessage[], start: number, end: number): HistoryMessage[] {
  const step = messages.length > 1 ? (end - start) / (messages.length - 1) : 0
  return messages.map((message, index) => ({ ...message, timestamp: (start + step * index) / 1000 }))
}

/** What Atlas asked Forge for. */
export const forgeTask =
  'Index the docs nightly into Turbopuffer and query it first, with the current search as the fallback. The plan is in docs/search/turbopuffer-trial.md.'

/** What Hermes tells a Bot when another Bot's answer comes back (`bot_mode_dm.py --run-delivery`). */
export function delivery(profile: string, output: string): string {
  return `[IMPORTANT: Background process proc_demo_${profile} completed normally (exit code 0).
Command: python3 ~/.hermes/hermes-agent/tools/bot_mode_dm.py --run-delivery --profile-home ~/.hermes/profiles/${profile} hermes -p ${profile}
Output:
${output}
]`
}

const atlasHelpers = `[ASYNC DELEGATION BATCH COMPLETE — deleg_demo]
A background fan-out unit you dispatched earlier — 3 subagent(s) — has finished; its consolidated results are below.

Dispatched: 2026-11-17 10:02:11 (2m40s ago)
Role: leaf   Model: claude-sonnet-5-5   Total duration: 158.2s

--- ✓ TASK 1/3: Price pgvector on our Postgres  (status=completed, api_calls=9, 96.4s) ---
**Nothing extra** to pay: it runs in the database we have.
- Index builds took **11 minutes** for 40k pages on a copy of production.
- The app's p95 went from 80 ms to 210 ms while they ran.

--- ✓ TASK 2/3: Price Qdrant on a server we run  (status=completed, api_calls=7, 81.0s) ---
About **$40 a month** for the smallest server that holds our index, plus one more thing to patch.

--- ✗ TASK 3/3: Load-test Turbopuffer with our queries  (status=failed, 158.2s) ---
(failed: the trial key ran out of requests)
Partial output:
The first 2,000 queries came back in **under 40 ms** at p95.`

/** Atlas compares vector databases, asks Forge to start, and a routine posts in the chat. The first five are from yesterday. */
export const atlasChat: HistoryMessage[] = [
  user('Compare the three vector databases we shortlisted for docs search and pick one.'),
  tool('web_search', 'pgvector vs Qdrant vs Turbopuffer pricing', { toolCallId: 'demo-search-pricing' }),
  tool('read_file', 'docs/search/requirements.md'),
  tool('web_search', 'Turbopuffer namespace limits', { toolCallId: 'demo-search-limits' }),
  tool('delegate_task', '3 helpers'),
  // Helpers' results, as Hermes stores them: one notice for the batch, one block a task.
  user(atlasHelpers, { displayKind: 'async_delegation_complete', displayText: 'Subagent Tasks Completed: Price pgvector on our Postgres (3 tasks)' }),
  reply(`**Turbopuffer** fits best: it's the cheapest at our size, and search stays fast with the 40k pages we index today.

| | Runs on | Cost for us | Watch out for |
| --- | --- | ---: | --- |
| **pgvector** | our Postgres | nothing extra | index builds slow the database our app leans on |
| **Qdrant** | a server we run | ~$40 a month | one more server to watch |
| **Turbopuffer** | object storage | ~$6 a month | newer, with a smaller community: see [their limits](https://docs.example.com/search/limits) |

I'd start with a two-week trial behind the existing search box. Want me to draft the plan for Forge?`),
  user('Yes, and keep the old search as a fallback. Our limits are on https://docs.example.com/search', { reactions: [{ emoji: '👍', byAgent: true }] }),
  tool('write_file', 'docs/search/turbopuffer-trial.md'),
  // Atlas messages other Bots, as Hermes stores the calls.
  tool('message_agent', 'forge', { toolCallId: 'demo-ask-forge', args: { target: 'forge', message: forgeTask } }),
  tool('message_agent', 'scribe', {
    toolCallId: 'demo-tell-scribe',
    args: { target: 'scribe', expects_reply: false, message: 'FYI for the release notes: docs search starts a two-week Turbopuffer trial this week.' }
  }),
  reply(
    `Done. The plan is in \`${demoDocuments.trialPlanPath}\` and I've asked Forge to start on it.

## Trial plan
- Index the docs nightly into Turbopuffer.
- Query Turbopuffer first, and fall back to the current search if it errors or takes over 300 ms.
- Compare both for two weeks on [the search dashboard](https://docs.example.com/search/stats).

> Keep the old search as a fallback.

That stays as you asked, so nobody notices if the trial misbehaves.`,
    { reactions: [{ emoji: '🎉', byAgent: false }] }
  ),
  // Forge's answer, as the background process that waited for it reports it.
  user(
    delivery(
      'forge',
      `{"outcome": "@forge answered.", "reply": "Started: the nightly job is in \`jobs/index-docs.ts\`, and the fallback has a test. The search index migration needs a database migration on staging, which I've asked for.", "status": "settled", "delivery_id": "demo"}`
    ),
    { displayKind: 'process_complete' }
  ),
  reply('Forge has started: the nightly job is written and the fallback is tested. It needs your OK in its chat to run the migration on staging.'),
  // What a routine set to post in the chat leaves there, as Hermes stores it.
  user(
    `[Cronjob "Competitor pricing watch" output — scheduled job, not the user. Review it, act on anything that needs action, and summarize for the chat.]

Northwind cut its Team plan from $12 to $10 a seat. The other two pages haven't changed.`,
    { displayKind: 'internal_notification' }
  ),
  reply("Northwind is now $2 a seat under us on Team. Nothing to do yet; I'll tell you if Pro moves too.")
]

/** Atlas makes two artifacts (`artifacts.ts`), whose cards show under its replies. */
export const artifactTurns: HistoryMessage[] = [
  user('Keep a board of everything left for the launch.'),
  tool('make_artifact', 'Launch board', { toolCallId: 'demo-make-board', args: { id: 'launch-board', name: 'Launch board', icon: 'board' } }),
  reply('Done. Seven things are open, and I’ll check it every hour.'),
  user('And how are signups?'),
  tool('make_artifact', 'Signups', { toolCallId: 'demo-make-signups', args: { id: 'signups', name: 'Signups', icon: 'chart' } }),
  reply('Up 34% on the week before, mostly from yesterday’s post.')
]

/** Forge takes Atlas's task and writes the migration it needs your OK to run. */
export const forgeChat: HistoryMessage[] = [
  // Another Bot's message, as Hermes stores it.
  user(`Message from 🤖 Atlas (@atlas): ${forgeTask}`, { displayKind: 'internal_notification' }),
  tool('read_file', 'docs/search/turbopuffer-trial.md'),
  tool('write_file', 'jobs/index-docs.ts'),
  tool('write_file', 'search/fallback.test.ts'),
  tool('terminal', 'npm test -- search'),
  reply(
    `Started: the nightly job is in \`jobs/index-docs.ts\`, and the fallback has a test. The search index migration needs a database migration on staging, which I've asked for.

I merged ${demoTrackedLinks.pullRequest} into main, so the docs index now builds every night. The flaky search test is still open as ${demoTrackedLinks.githubIssue}, and the batch size comes from ${demoTrackedLinks.page}.

Next:

- Re-run the backfill on staging once ${demoTrackedLinks.openPullRequest} is reviewed.
- Watch query times on [the search dashboard](${demoTrackedLinks.dashboard}) for a week, then switch the default.
- Close ${demoTrackedLinks.githubIssue} if the test passes ten runs in a row.

The index uses \`pages.body_tsv\`, so nothing changes for readers until then; Ivy asked for the numbers in [the search dashboard](${demoTrackedLinks.dashboard}) and ${demoTrackedLinks.longPage} before Friday.

| Check | Result | Link |
|---|---|---|
| Index build | 4 min | ${demoTrackedLinks.pullRequest} |
| Search test | Flaky | ${demoTrackedLinks.githubIssue} |
| Batch size | 5,000 rows | ${demoTrackedLinks.page} |`
  ),
  user(`Add the search index migration and run it on staging.\n\n@file:${demoDocuments.specPath}`),
  tool('write_file', 'migrations/0042_search_index.sql'),
  tool('terminal', 'npm test -- search'),
  reply(`The migration adds a GIN index on \`pages.body_tsv\` and backfills it in batches of 5,000, so staging stays responsive. Tests pass.

Running it on staging needs your OK.`)
]

export const chartPath = '/home/hermes/.hermes/profiles/ops/cache/cpu-overnight.png'

/** Ops reports on the night, and asks Ledger about a cost. */
export const opsChat: HistoryMessage[] = [
  user('How did the servers do overnight?'),
  tool('terminal', 'ssh web-1 uptime && df -h /'),
  tool('image_generate', 'CPU chart, last 12 hours'),
  user(
    `[IMPORTANT: Background process proc_demo completed normally (exit code 0).
Command: ./verify-backups.sh --all
Output:
web-1: backup verified
web-2: backup verified
db-1: backup verified
]`,
    { displayKind: 'process_complete', displayText: 'Background Process Finished: ./verify-backups.sh --all' }
  ),
  tool('terminal', 'ssh db-1 df -h /'),
  reply(`All 3 servers healthy, backups verified.
web-1: CPU peaked at 61% during the 03:00 backup.
web-2: under 40% all night.
db-1: disk at 78%, up from 74% yesterday.
MEDIA:${chartPath}`),
  // A reply to two lines of the report, each answered under its quote.
  user(`> Ops: web-1: CPU peaked at 61% during the 03:00 backup.

Fine, leave the backup where it is.

> Ops: db-1: disk at 78%, up from 74% yesterday.

What did its bigger disk cost us in October?`),
  tool('message_agent', 'ledger', { toolCallId: 'demo-ask-ledger', args: { target: 'ledger', message: "What did db-1's extra 200 GB of disk cost in October?" } }),
  reply("I've asked Ledger, who keeps the invoices."),
  // A long answer Hermes cut to nothing on the way back (hermes-agent#152075).
  user(delivery('ledger', '[… output truncated — showing last 0 chars]'), { displayKind: 'process_complete' }),
  reply("Ledger finished, but its answer didn't reach me. It's in Ledger's chat.")
]

export const diskPath = '/home/hermes/.hermes/profiles/ops/work/disk.html'
export const pricingPath = '/home/hermes/.hermes/profiles/atlas/work/pricing.html'

/** Ops shows disk use per server as bars you can tap. */
export const diskTurn: HistoryMessage[] = [
  user('Show me disk use on each server.'),
  tool('terminal', 'for h in web-1 web-2 db-1; do ssh $h df -h /; done'),
  tool('write_file', 'work/disk.html'),
  reply(`Disk use on each server this morning. Tap one for its biggest folders.\n::preview{file="${diskPath}" height="220"}`)
]

/** Atlas's pricing comparison in the room, as a widget you can set the team size in. */
export const pricingReply = `I checked the three competitors' pricing pages again; nobody changed theirs this week. Here's what each would cost us:\n::preview{file="${pricingPath}"}`

/** Ops reads the morning summary aloud. */
export const voiceMemoTurn: HistoryMessage[] = [
  user("Read me the morning summary, I'm driving."),
  tool('text_to_speech', [...demoMedia.voiceMemoText].slice(0, 80).join(''), { toolCallId: 'demo-tts', args: { text: demoMedia.voiceMemoText } }),
  reply(`Here's the summary as a voice memo.\nMEDIA:${demoMedia.voiceMemoPath}`)
]

/** Ledger's chat from weeks ago, which only the pretend gateway holds at first. */
export const ledgerEarlier: HistoryMessage[] = [
  user('Are all the September receipts in for the VAT return?'),
  reply(
    "All but two. I matched 39 of 41 receipts to the bank statement; the two **Hetzner** invoices are missing, so I've asked their billing team for copies."
  ),
  user('Thanks. File the return once they arrive.')
]

/** The Home gateway's two chats. `ago` gives ms since 1970. */
export function homeChats(ago: (minutes: number) => number): Record<'default' | 'pantry', HistoryMessage[]> {
  return {
    default: [
      user("It's getting cold. Put the heating back on the winter schedule.", { timestamp: ago(5) / 1000 }),
      tool('home_assistant', 'climate.set_schedule winter'),
      reply("The heating's back on the **winter schedule**: 21° from 6:30 to 9:00 and from 17:00 to 22:30, and 16° overnight.", { timestamp: ago(3) / 1000 })
    ],
    pantry: [
      user("What can I cook this week with what's in the fridge?", { timestamp: ago(52) / 1000 }),
      reply(
        `Three dinners, all under 30 minutes:

- Leek and potato soup
- Chickpea curry with the spinach
- Omelettes with the last of the mushrooms

You'd only need to buy coriander and a lemon.`,
        { timestamp: ago(50) / 1000 }
      )
    ]
  }
}

/**
 * Scout's chat: a reply you stopped on Hermes 1.0, which holds the two messages queued behind it until you
 * resume them or send another.
 */
export const heldQueueChat: HistoryMessage[] = [
  user('Find leads for next week: design studios in Lisbon that might need a CRM.'),
  reply(`Three new leads for next week so far:

1. **Atelier Norte**, 24 people, still tracking clients in spreadsheets.
2. **Casa Mar Studio**, 61 people, hiring an operations lead.`)
]

export const heldQueueMessages = ['Only studios with fewer than 50 people.', 'Then draft a short intro email for the top three.']
