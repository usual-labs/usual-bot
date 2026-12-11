/**
 * The notifications' demo. Settings › Notifications shows this browser signed up with the plugin
 * (`PushDevice.showDemo`); push itself needs a real gateway. `?demo-alert` shows the alert a Bot
 * waiting on you makes while Usual Bot is in front, a moment after the page opens, from a chat that
 * isn't on screen; `?demo-alert=message` a reply's.
 */
import { registerDemo } from '@/demo/registry'

let shown = false

registerDemo((model, { scene, flags }) => {
  const kind = flags.get('demo-alert')
  if (kind === null || scene !== 'work' || shown) return
  shown = true
  setTimeout(() => {
    const contact = model.contacts.find((candidate) => candidate.kind === 'agent' && !model.isShown(candidate.id))
    if (!contact) return
    const alert =
      kind === 'message'
        ? { id: 'demo-alert-message', kind: 'message' as const, preview: 'The release notes are ready. I kept them to one page.' }
        : { id: 'demo-alert-needs-you', kind: 'needsYou' as const, preview: 'Can I run the migration on the staging database?' }
    model.events.emit('alert', { contact, alert })
  }, 1_500)
})
