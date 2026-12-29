/**
 * Appearance, how chats show and send, push to talk, the Bots you've hidden and a Bot's browser.
 * Kept on this Mac.
 */
import { useEffect, useState } from 'react'
import { HiddenBotsSettings } from '@/features/profile/HiddenBots'
import { BrowserSettings } from '@/features/screen/BrowserSettings'
import { isAppleKeyboard } from '@/features/shell/keyboard'
import { useIsPhone } from '@/features/shell/navigation'
import { AboutSection } from '@/features/settings/About'
import { DiagnosticsSettings } from '@/features/settings/DiagnosticsSettings'
import { LabsSettings } from '@/features/settings/LabsSettings'
import { MacSettings } from '@/features/settings/MacSettings'
import { PushToTalkSettings } from '@/features/settings/PushToTalkSettings'
import { useChatPreferences } from '@/features/settings/chatPreferences'
import { SettingsPicker, SettingsSection, SettingsToggle } from '@/features/settings/parts'
import { useActiveGateway } from '@/model/react'
import { type Appearance, appearance, setAppearance } from '@/theme/appearance'
import { desktop } from '@/lib/desktop'

export function GeneralSettings() {
  const isPhone = useIsPhone()
  const gateway = useActiveGateway()
  return (
    <div className="flex flex-col gap-6">
      <AppearanceSection />
      <ChatSection showsSendKey={!isPhone} />
      {gateway && <HiddenBotsSettings />}
      <BrowserSettings />
      {desktop && <MacSettings />}
      {(desktop || !isPhone) && <PushToTalkSettings />}
      <LabsSettings />
      <DiagnosticsSettings />
      {/* In a narrow window About is at the end of the Settings list. */}
      {!isPhone && <AboutSection />}
    </div>
  )
}

function AppearanceSection() {
  const [choice, setChoice] = useState<Appearance>(appearance)
  return (
    <SettingsSection title="Appearance">
      <SettingsPicker
        label="Theme"
        value={choice}
        onChange={(value) => {
          setAppearance(value as Appearance)
          setChoice(value as Appearance)
        }}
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
      note="⌘+ and ⌘− zoom too. ⌘0 goes back to 100%."
      value={String(step)}
      onChange={(value) => zoom.choose(Number(value))}
      choices={zoom.steps.map((level) => ({ value: String(level), label: `${Math.round(level * 100)}%` }))}
    />
  )
}

function ChatSection({ showsSendKey }: { showsSendKey: boolean }) {
  const preferences = useChatPreferences()
  const command = isAppleKeyboard() ? '⌘Return' : 'Ctrl+Return'
  return (
    <SettingsSection title="Chat">
      <SettingsToggle label="Show routine results in full" note={`Otherwise each is one line you ${showsSendKey ? 'click' : 'tap'} to read.`} checked={preferences.showsRoutineResults} onChange={(on) => preferences.set('showsRoutineResults', on)} />
      <SettingsToggle
        label="Show posts from X"
        note={`A link to a post on X shows the post. This Mac asks X for it, so X sees your address.`}
        checked={preferences.showsXPosts}
        onChange={(on) => preferences.set('showsXPosts', on)}
      />
      {showsSendKey && (
        <SettingsPicker
          label="Send messages with"
          note={`${isAppleKeyboard() ? '⇧Return' : 'Shift+Return'} adds a line. Quick Message sends with Return; ⌘Return opens the chat.`}
          value={preferences.commandReturnToSend ? 'command' : 'return'}
          onChange={(value) => preferences.set('commandReturnToSend', value === 'command')}
          choices={[
            { value: 'return', label: 'Return' },
            { value: 'command', label: command }
          ]}
        />
      )}
      {showsSendKey && <SettingsToggle label="Show the terminal" note={`A shell on the Hermes computer, under each Bot’s chat. ${isAppleKeyboard() ? '⌘J' : 'Ctrl+J'} opens it.`} checked={preferences.offersTerminal} onChange={(on) => preferences.set('offersTerminal', on)} />}
    </SettingsSection>
  )
}
