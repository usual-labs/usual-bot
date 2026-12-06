/**
 * Port of HermesKit/Stores/Demo+Home.swift: the demo's second gateway, "Home", a smaller made-up
 * team, one of them the gateway's own `default` profile, as every gateway has.
 */
import { makeContact } from '@/model/contact'
import type { GatewayModel } from '@/model/gateway/GatewayModel'
import type { DemoContext } from '@/demo/registry'

export const homeAddress = 'https://home.example.com'

const bots = [
  { id: 'default', name: 'Hermes', preview: 'The heating’s back on the winter schedule', minutesAgo: 3, about: 'Runs the house: heating, lights and the shopping list.' },
  {
    id: 'pantry',
    name: 'Pantry',
    preview: 'Three dinners for this week, all under 30 minutes',
    minutesAgo: 50,
    about: 'Plans meals from what’s in the fridge and writes the shopping list.'
  },
  { id: 'garden', name: 'Garden', preview: 'Frost tonight: cover the lemon tree', minutesAgo: 8 * 60, about: 'Keeps the watering schedule and warns about the weather.' }
]

/** Fills `model` with the Home gateway. */
export function showHomeDemo(model: GatewayModel, context: DemoContext) {
  model.showDemo((demo) => {
    demo.contacts = bots.map((bot) =>
      makeContact({
        id: bot.id,
        name: bot.name,
        preview: bot.preview,
        lastActive: context.ago(bot.minutesAgo),
        chatId: `demo-home-${bot.id}`,
        details: { profile: bot.id, description: bot.about, model: 'claude-haiku-5-5', provider: 'anthropic', skillCount: 4 }
      })
    )
    // Work going on after a reply: Hermes left a command running in the background, and Garden's
    // routine runs in a session of its own.
    demo.thread('default').showDemo({ unreadCount: 1, working: true })
    demo.thread('pantry').showDemo({})
    demo.setRunningRoutines(['garden'])
    demo.plugin.showDemo(context.flags.has('demo-plugin-update'))
    demo.details = { version: '0.23.6', isHealthy: true, account: 'Demo user' }
  })
}
