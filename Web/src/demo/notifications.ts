/**
 * The notifications' demo. Settings › Notifications shows this browser signed up with the plugin
 * (`PushDevice.showDemo`); push itself needs a real gateway. `?demo-alert` shows the alert a Bot
 * waiting on you makes while Usual Bot is in front, a moment after the page opens, from a chat that
 * isn't on screen: Forge's approval, which a hidden tab's notification can answer; `?demo-alert=message`
 * a reply's, and `?demo-alert=result` a routine's result in the Inbox.
 */
import { chatPreferences } from '@/features/settings/chatPreferences'
import { registerDemo } from '@/demo/registry'
import { announceResult, routineInbox } from '@/model/routines/inbox'

let shown = false

registerDemo((model, { scene, flags }) => {
  const kind = flags.get('demo-alert')
  if (kind === null || scene !== 'work' || shown) return
  shown = true
  setTimeout(() => {
    if (kind === 'result') {
      const result = routineInbox(model).results.find((item) => item.unread)
      if (result) announceResult(model, result)
      return
    }
    // Forge's approval, when Forge isn't on screen: its notification offers Allow once and Don't allow where the browser shows buttons.
    const forge = kind === 'message' ? undefined : model.contacts.find((candidate) => candidate.id === 'forge' && !model.isShown(candidate.id))
    const contact = forge ?? model.contacts.find((candidate) => candidate.kind === 'agent' && !model.isShown(candidate.id))
    if (!contact) return
    const alert =
      kind === 'message'
        ? { id: 'demo-alert-message', kind: 'message' as const, preview: 'The release notes are ready. I kept them to one page.' }
        : forge
          ? { id: 'demo-approval', kind: 'needsYou' as const, preview: chatPreferences.advancedView ? 'Wants to run “psql "$STAGING_DATABASE_URL" -f migrations/0042_search_index.sql”' : 'Wants to run a command' }
          : { id: 'demo-alert-needs-you', kind: 'needsYou' as const, preview: 'Can I run the migration on the staging database?' }
    model.events.emit('alert', { contact, alert })
  }, 1_500)
})
