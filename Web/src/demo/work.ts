/**
 * Port of HermesKit/Stores/Demo.swift's Bots, room and sidebar: the demo's main gateway, "Work",
 * with a made-up team, one room, two sections and a hidden Bot. The transcripts (DemoChats) are the
 * chat port's; until then each chat shows the sidebar's states.
 */
import { type Contact, makeContact } from '@/model/contact'
import type { GatewayModel } from '@/model/gateway/GatewayModel'
import { contactFromRoom, type RoomSummary } from '@/model/rooms/room'
import type { DemoContext } from '@/demo/registry'

export const workAddress = 'https://hermes.example.com'

const product = { id: 'demo-product', name: 'Product' }
const backOffice = { id: 'demo-back-office', name: 'Back office' }
export const opsTask = 'Find what’s filling the disk on db-1.'
export const tutorReply = 'Tomorrow’s lesson is ready: ordering at a café, 10 minutes.'

interface DemoBot {
  id: string
  name: string
  preview: string
  minutesAgo: number
  about: string
  section?: { id: string; name: string }
  isPinned?: boolean
}

const bots: DemoBot[] = [
  {
    id: 'forge',
    name: 'Forge',
    preview: 'Needs your OK to run the migration',
    minutesAgo: 2,
    about: 'Writes and ships code across the web app and the API; opens pull requests.',
    section: product
  },
  {
    id: 'atlas',
    name: 'Atlas',
    preview: 'Turbopuffer fits best: cheapest at our size, and…',
    minutesAgo: 14,
    about: 'Researches tools, papers and competitors, and writes short recommendations.',
    section: product,
    isPinned: true
  },
  {
    id: 'scribe',
    name: 'Scribe',
    preview: 'Two headline options for the launch post',
    minutesAgo: 95,
    about: 'Drafts posts, release notes and emails in the house style.',
    isPinned: true
  },
  {
    id: 'ops',
    name: 'Ops',
    preview: opsTask,
    minutesAgo: 1,
    about: 'Watches servers, backups and costs, and reports each morning.',
    section: backOffice
  },
  { id: 'tutor', name: 'Tutor', preview: tutorReply, minutesAgo: 18 * 60, about: 'Teaches Dutch in short daily lessons, with a review every week.' },
  { id: 'scout', name: 'Scout', preview: 'Three new leads for next week', minutesAgo: 3 * 1440, about: 'Finds leads: new companies to talk to, each week.' },
  {
    id: 'ledger',
    name: 'Ledger',
    preview: 'October invoices are drafted for review',
    minutesAgo: 26 * 60,
    about: 'Keeps the books: invoices, receipts and the monthly close.',
    section: backOffice
  }
]

const courier: DemoBot = {
  id: 'courier',
  name: 'Courier',
  preview: 'The weekly newsletter went out',
  minutesAgo: 3 * 1440,
  about: 'Sends the weekly newsletter and answers replies to it.'
}

function agent(bot: DemoBot, context: DemoContext): Contact {
  return makeContact({
    id: bot.id,
    name: bot.name,
    preview: bot.preview,
    lastActive: context.ago(bot.minutesAgo),
    isPinned: bot.isPinned ?? false,
    chatId: `demo-${bot.id}`,
    details: { profile: bot.id, description: bot.about, model: 'claude-sonnet-5-5', provider: 'anthropic', skillCount: 12 },
    sectionId: bot.section?.id,
    sectionName: bot.section?.name
  })
}

export function launchRoom(context: DemoContext): RoomSummary {
  return {
    id: 'launch',
    name: 'Launch crew',
    members: ['forge', 'atlas', 'scribe'].map((id) => ({ id, profile: id, handle: id })),
    updatedAt: context.ago(29),
    latestSeq: 9
  }
}

/** Fills `model` with the Work gateway. */
export function showWorkDemo(model: GatewayModel, context: DemoContext) {
  model.showDemo((demo) => {
    const room = launchRoom(context)
    const roomContact = { ...contactFromRoom(room), preview: 'Forge: The migration ran on staging, so search is ready for Thursday.', lastActive: context.ago(29) }
    demo.contacts = [...bots.map((bot) => agent(bot, context)), roomContact]
    // One Bot hidden, so Settings › General has one to show again.
    demo.hiddenBots = [agent(courier, context)]
    demo.sections.adoptShared({ sections: [product, backOffice] })
    const thread = (id: string) => demo.thread(id)
    // Forge asks to run a migration, Scribe asks which headline, Ledger for a password and a key:
    // three Bots need you. Atlas's last reply is unread and Ops is in the middle of one.
    thread('forge').showDemo({ needsYou: true })
    thread('atlas').showDemo({ unreadCount: 1 })
    thread('scribe').showDemo({ needsYou: true })
    thread('ops').showDemo({ working: true })
    thread('tutor').showDemo({})
    thread('scout').showDemo({})
    // Marked unread from an earlier reply, to come back to: a dot, and no count.
    thread('ledger').showDemo({ needsYou: true, markedUnread: true })
    const launch = demo.makeRoomThread(room)
    launch.showDemo({ preview: roomContact.preview })
    demo.rooms.set(launch.contactId, launch)
    demo.plugin.showDemo(context.flags.has('demo-plugin-update'))
    demo.details = { version: '0.23.6', isHealthy: true, account: 'Demo user' }
  })
}
