/** What alerts you, the gateways it comes from, and the Bots and rooms it's about. */
import { ChatAlertsSettings } from '@/features/notifications/ChatAlertsControls'
import { gatewayName } from '@/features/sidebar/GatewayStatusButton'
import { SettingsNote, SettingsSection, SettingsToggle } from '@/features/settings/parts'
import { desktop } from '@/lib/desktop'
import { notificationCenter } from '@/model/notifications/center'
import { useModel } from '@/model/observable'
import { useActiveGateway, useApp } from '@/model/react'

export function NotificationSettings() {
  const app = useApp()
  const gateway = useActiveGateway()
  const choices = useModel(useModel(notificationCenter(app)).choices)
  const any = choices.anyEnabled
  // More than one gateway, and the one in use has a plugin that can't say which sent a notification.
  const needsUpdate = app.gateways.length > 1 && gateway !== null && gateway.plugin.isInstalled && !gateway.plugin.tagsGateway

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
      {app.gateways.length > 0 && (
        <SettingsSection title="Notify me from" footer={`Each gateway’s notifications are for this ${desktop ? 'Mac' : 'device'} only.`}>
          {app.gateways.map((saved) => (
            <SettingsToggle key={saved.id} label={gatewayName(saved)} checked={choices.notifies(saved.id)} onChange={(on) => choices.setNotifies(saved.id, on)} />
          ))}
          {needsUpdate && gateway && <SettingsNote>Update the Usual Bot plugin on {gatewayName(app.activeGateway ?? gateway.summary)} so its notifications open the right chat.</SettingsNote>}
        </SettingsSection>
      )}
      {gateway && <ChatAlertsSettings gateway={gateway} />}
      <p className="px-1 text-[12px] leading-snug text-secondary-ink">
        This Mac is notified while Usual Bot is open, also with its window closed. Once you quit it, only your iPhone is. Your Mac’s notification settings for Usual Bot, and Focus, can also silence alerts.
      </p>
    </div>
  )
}
