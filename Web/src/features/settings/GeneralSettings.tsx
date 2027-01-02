/**
 * Appearance, how chats show and send, the Bots you've hidden, Quick Message, and the Mac's own: opening at login, the menu bar
 * and updates. Kept on this device, and on the others those you sync.
 */
import { useEffect, useState } from 'react'
import { HiddenBotsSettings } from '@/features/profile/HiddenBots'
import { isAppleKeyboard } from '@/features/shell/keyboard'
import { useIsPhone } from '@/features/shell/navigation'
import { QuickMessageSection, ThisMacSection, UpdatesSection, useDesktopChoices } from '@/features/settings/MacSettings'
import { useChatPreferences } from '@/features/settings/chatPreferences'
import { SettingsPicker, SettingsSection, SettingsToggle } from '@/features/settings/parts'
import { SyncedSettings, SyncedSettingsSection } from '@/features/settings/SyncedSettings'
import { type Appearance, setAppearance, useAppearance } from '@/theme/appearance'
import { desktop } from '@/lib/desktop'
import { useActiveGateway } from '@/model/react'

export function GeneralSettings() {
  const isPhone = useIsPhone()
  const gateway = useActiveGateway()
  const [isListing, setListing] = useState(false)
  if (isListing && gateway) return <SyncedSettings back={() => setListing(false)} />
  return (
    <div className="flex flex-col gap-6">
      <AppearanceSection />
      <ChatSection showsSendKey={!isPhone} />
      {gateway && <SyncedSettingsSection open={() => setListing(true)} />}
      {gateway && <HiddenBotsSettings />}
      {desktop && (
        <>
          <QuickMessageSection />
          <ThisMacSection />
          <UpdatesSection />
        </>
      )}
    </div>
  )
}

function AppearanceSection() {
  const choice = useAppearance()
  return (
    <SettingsSection title="Appearance">
      <SettingsPicker
        label="Theme"
        value={choice}
        sync="theme"
        onChange={(value) => setAppearance(value as Appearance)}
        choices={[
          { value: 'system', label: 'Follow System' },
          { value: 'light', label: 'Light' },
          { value: 'dark', label: 'Dark' }
        ]}
      />
      <ZoomPicker />
    </SettingsSection>
  )
}

/** The window's zoom, as View's items and ⌘+ and ⌘− change it. */
function ZoomPicker() {
  const zoom = desktop?.zoom
  const [step, setStep] = useState(1)
  useEffect(() => {
    if (!zoom) return
    void zoom.read().then(setStep)
    return zoom.onChange(setStep)
  }, [zoom])
  if (!zoom) return null
  return (
    <SettingsPicker
      label="Zoom"
      value={String(step)}
      onChange={(value) => zoom.choose(Number(value))}
      choices={zoom.steps.map((level) => ({ value: String(level), label: `${Math.round(level * 100)}%` }))}
    />
  )
}

function ChatSection({ showsSendKey }: { showsSendKey: boolean }) {
  const preferences = useChatPreferences()
  const [choices, choose] = useDesktopChoices()
  if (!showsSendKey && !choices) return null
  const command = isAppleKeyboard() ? '⌘Return' : 'Ctrl+Return'
  return (
    <SettingsSection title="Chat">
      {showsSendKey && (
        <SettingsPicker
          label="Send messages with"
          sync="sendKey"
          note={`${isAppleKeyboard() ? '⇧Return' : 'Shift+Return'} adds a line.`}
          value={preferences.commandReturnToSend ? 'command' : 'return'}
          onChange={(value) => preferences.set('commandReturnToSend', value === 'command')}
          choices={[
            { value: 'return', label: 'Return' },
            { value: 'command', label: command }
          ]}
        />
      )}
      {choices && <SettingsToggle label="Check spelling while typing" checked={choices.spellCheck} onChange={(spellCheck) => choose({ spellCheck })} />}
    </SettingsSection>
  )
}
