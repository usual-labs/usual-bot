/** What alerts you, and the Bots and rooms it's about. */
import { ChatAlertsSettings } from '@/features/notifications/ChatAlertsControls'
import { SettingsSection, SettingsToggle } from '@/features/settings/parts'
import { notificationCenter } from '@/model/notifications/center'
import { useModel } from '@/model/observable'
import { useActiveGateway, useApp } from '@/model/react'

export function NotificationSettings() {
  const app = useApp()
  const gateway = useActiveGateway()
  const choices = useModel(useModel(notificationCenter(app)).choices)
  const any = choices.anyEnabled

  return (
    <div className="flex flex-col gap-6">
      <SettingsSection
        title="Alerts"
        footer="Alerts appear unless you’re reading that chat. While Usual Bot is in front, they show inside the window. Hiding previews keeps what Bots say and ask for out of new notifications."
      >
        <SettingsToggle label="Messages and replies" checked={choices.get('messages')} onChange={(on) => choices.set('messages', on)} />
        <SettingsToggle label="When a Bot needs you" checked={choices.get('needsYou')} onChange={(on) => choices.set('needsYou', on)} />
        <SettingsToggle label="Finished background tasks" checked={choices.get('tasks')} onChange={(on) => choices.set('tasks', on)} />
        <SettingsToggle label="Play a sound" checked={choices.get('sound')} onChange={(on) => choices.set('sound', on)} disabled={!any} />
        <SettingsToggle label="Show previews" checked={choices.get('previews')} onChange={(on) => choices.set('previews', on)} disabled={!any} />
      </SettingsSection>
      {gateway && <ChatAlertsSettings gateway={gateway} />}
      <p className="px-1 text-[12px] leading-snug text-secondary-ink">
        This Mac is notified while Usual Bot is open, also with its window closed. Once you quit it, only your iPhone is. Your Mac’s notification settings for Usual Bot, and Focus, can also silence alerts.
      </p>
    </div>
  )
}
