/**
 * Port of UsualUI/Settings/SettingsView.swift's `GeneralSettings` and its General page: the view,
 * appearance, how chats show and send, push to talk, the Bots you've hidden, a Bot's browser, and the web's own: installing
 * Usual Bot as an app. Kept per browser.
 *
 * Zoom, launch at login and Quick Message's shortcut are only in Usual Bot Desktop: a browser has its
 * own zoom, and its text size does iPhone's chat text size.
 */
import { useEffect, useState } from 'react'
import { Button } from '@/components/ui/button'
import { HiddenBotsSettings } from '@/features/profile/HiddenBots'
import { BrowserSettings } from '@/features/screen/BrowserSettings'
import { isAppleKeyboard } from '@/features/shell/keyboard'
import { useIsPhone } from '@/features/shell/navigation'
import { installPrompt } from '@/features/notifications/pwa'
import { AboutSection } from '@/features/settings/About'
import { DiagnosticsSettings } from '@/features/settings/DiagnosticsSettings'
import { LabsSettings } from '@/features/settings/LabsSettings'
import { MacSettings } from '@/features/settings/MacSettings'
import { PushToTalkSettings } from '@/features/settings/PushToTalkSettings'
import { ViewChoice } from '@/features/settings/ViewChoice'
import { useChatPreferences } from '@/features/settings/chatPreferences'
import { SettingsActions, SettingsNote, SettingsPicker, SettingsSection, SettingsToggle } from '@/features/settings/parts'
import { useModel } from '@/model/observable'
import { useActiveGateway } from '@/model/react'
import { type Appearance, appearance, setAppearance } from '@/theme/appearance'
import { desktop, isDesktop } from '@/lib/desktop'

export function GeneralSettings() {
  const isPhone = useIsPhone()
  const gateway = useActiveGateway()
  return (
    <div className="flex flex-col gap-6">
      <SettingsSection title="View">
        <ViewChoice />
      </SettingsSection>
      <AppearanceSection />
      <ChatSection showsSendKey={!isPhone} />
      {gateway && <HiddenBotsSettings />}
      <BrowserSettings />
      {isDesktop && <MacSettings />}
      {(isDesktop || !isPhone) && <PushToTalkSettings />}
      <InstallSection />
      <LabsSettings />
      <DiagnosticsSettings />
      {/* On a phone About is at the end of the Settings list, as on iPhone. */}
      {!isPhone && <AboutSection />}
    </div>
  )
}

function AppearanceSection() {
  const [choice, setChoice] = useState<Appearance>(appearance)
  return (
    <SettingsSection title="Appearance" footer={isDesktop ? undefined : 'Your browser’s zoom makes everything bigger or smaller.'}>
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

/** Usual Bot Desktop's own zoom, as View's items and ⌘+ and ⌘− change it. */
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
        note={`A link to a post on X shows the post. ${isDesktop ? 'This Mac asks X for it, so X sees your address.' : 'Your Usual Bot server asks X for it, so X sees its address.'}`}
        checked={preferences.showsXPosts}
        onChange={(on) => preferences.set('showsXPosts', on)}
      />
      {showsSendKey && (
        <SettingsPicker
          label="Send messages with"
          note={`${isAppleKeyboard() ? '⇧Return' : 'Shift+Return'} adds a line.${isDesktop ? ' Quick Message sends with Return; ⌘Return opens the chat.' : ''}`}
          value={preferences.commandReturnToSend ? 'command' : 'return'}
          onChange={(value) => preferences.set('commandReturnToSend', value === 'command')}
          choices={[
            { value: 'return', label: 'Return' },
            { value: 'command', label: command }
          ]}
        />
      )}
    </SettingsSection>
  )
}

/** Install as an app, where the browser offers it; on iPhone and iPad, how to add it to the Home Screen. */
function InstallSection() {
  const prompt = useModel(installPrompt)
  // Usual Bot Desktop is the app already.
  if (isDesktop || prompt.installed) return null
  if (!prompt.canPrompt && !prompt.needsHomeScreen) return null
  return (
    <SettingsSection
      title="App"
      footer="As an app, Usual Bot opens in its own window, shows the unread count on its icon and starts even when the server can’t be reached, with the chats this browser kept."
    >
      {prompt.canPrompt ? (
        <SettingsActions>
          <Button type="button" size="sm" onClick={() => void prompt.install()}>
            Install Usual Bot
          </Button>
        </SettingsActions>
      ) : (
        <SettingsNote tone="ink">In Safari, tap Share, then Add to Home Screen. Open Usual Bot from your Home Screen to get notifications.</SettingsNote>
      )}
    </SettingsSection>
  )
}
