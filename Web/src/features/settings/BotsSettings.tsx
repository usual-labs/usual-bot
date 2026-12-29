/**
 * Settings › Bots: each Bot, opening its profile (where its own settings are), the ones you've hidden,
 * and ways to add one. What a Bot is set up with stays in its profile; this page only finds it.
 */
import { ChevronRight, Download, UserPlus } from 'lucide-react'
import { AgentAvatar } from '@/components/avatar/AgentAvatar'
import { askHermes } from '@/features/askHermes/askHermes'
import { bringOverRequests } from '@/features/bringOver/BringOverFlow'
import { HiddenBotsSettings } from '@/features/profile/HiddenBots'
import { useShell } from '@/features/shell/ShellContext'
import { useShellNavigation } from '@/features/shell/navigation'
import { SettingsNote, SettingsSection } from '@/features/settings/parts'
import { mainBot } from '@/model/mainBot'
import { rosterOrder } from '@/model/contact'
import { useModel } from '@/model/observable'
import { useActiveGateway } from '@/model/react'

const rowClass = 'flex min-h-11 w-full cursor-pointer items-center gap-2.5 px-3.5 py-2 text-left text-[14px] text-ink outline-none hover:bg-selection focus-visible:bg-selection'

export function BotsSettings({ asksHermes = false }: { asksHermes?: boolean }) {
  const gateway = useActiveGateway()
  useModel(gateway)
  const navigation = useShellNavigation()
  const shell = useShell()
  if (!gateway) {
    return (
      <SettingsSection title="Your Bots">
        <SettingsNote>You’re not connected to a gateway. Sign in from the main window.</SettingsNote>
      </SettingsSection>
    )
  }
  const main = mainBot(gateway)
  const bots = gateway.contacts.filter((contact) => contact.kind === 'agent').sort(rosterOrder)
  return (
    <div className="flex flex-col gap-6">
      <SettingsSection title="Your Bots" footer="A Bot’s model, skills, voice and notifications are in its profile.">
        {bots.length === 0 && <SettingsNote>No Bots yet.</SettingsNote>}
        {bots.map((bot) => (
          <button key={bot.id} type="button" className={rowClass} onClick={() => navigation.openContact(bot.id, { panel: true })} aria-description="Opens its profile">
            <AgentAvatar contact={{ ...bot, activity: 'idle' }} size={26} />
            <span className="min-w-0 flex-1 truncate">{bot.name}</span>
            {bot.id === main?.id && <span className="text-[13px] text-secondary-ink">Main</span>}
            <ChevronRight aria-hidden="true" className="size-4 text-secondary-ink" />
          </button>
        ))}
      </SettingsSection>
      <HiddenBotsSettings />
      <SettingsSection title="Add a Bot" footer="Your main Bot brings others over with Hermes’s importer.">
        <button type="button" className={rowClass} onClick={() => shell.newBot()}>
          <UserPlus aria-hidden="true" className="size-4 text-secondary-ink" />
          New Bot
        </button>
        <button type="button" className={rowClass} onClick={() => bringOverRequests.open()} aria-description="Brings Bots over from Grok Bot, OpenClaw and others">
          <Download aria-hidden="true" className="size-4 text-secondary-ink" />
          Bring Over Another Bot
        </button>
      </SettingsSection>
      {/* The Mac's sidebar has its own Ask Hermes button; a phone's list has none. */}
      {asksHermes && (
        <SettingsSection title="Ask Hermes" footer="Your main Bot sets up what Usual Bot has no screen for.">
          <button type="button" className={rowClass} onClick={() => askHermes()}>
            Ask Hermes
          </button>
        </SettingsSection>
      )}
    </div>
  )
}
