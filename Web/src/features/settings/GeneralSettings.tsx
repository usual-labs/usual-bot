/**
 * Port of UsualUI/Settings/SettingsView.swift's `GeneralSettings` and its General page: the view,
 * appearance, how chats show and send, push to talk, the Bots you've hidden, a Bot's browser, and the web's own: installing
 * Usual Bot as an app. Kept per browser.
 *
 * Not on the web: Zoom (the browser's own zoom does it, ⌘+ and ⌘−), iPhone's chat text size (the
 * browser's text size), Launch at Login and the Quick Message shortcut recorder (docs/agents/web.md
 * › Not on the web).
 */
import { useState } from 'react'
import { Button } from '@/components/ui/button'
import { HiddenBotsSettings } from '@/features/profile/HiddenBots'
import { BrowserSettings } from '@/features/screen/BrowserSettings'
import { isAppleKeyboard } from '@/features/shell/keyboard'
import { useIsPhone } from '@/features/shell/navigation'
import { installPrompt } from '@/features/notifications/pwa'
import { AboutSection } from '@/features/settings/About'
import { PushToTalkSettings } from '@/features/settings/PushToTalkSettings'
import { ViewChoice } from '@/features/settings/ViewChoice'
import { useChatPreferences } from '@/features/settings/chatPreferences'
import { SettingsActions, SettingsNote, SettingsPicker, SettingsSection, SettingsToggle } from '@/features/settings/parts'
import { PauseAllSection } from '@/features/pause/Pausing'
import { useModel } from '@/model/observable'
import { useActiveGateway } from '@/model/react'
import { type Appearance, appearance, setAppearance } from '@/theme/appearance'
import { isDesktop } from '@/lib/desktop'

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
      {!isPhone && <PushToTalkSettings />}
      {gateway && <HiddenBotsSettings />}
      {gateway && <PauseAllSection gateway={gateway} />}
      <BrowserSettings />
      <InstallSection />
      {/* On a phone About is at the end of the Settings list, as on iPhone. */}
      {!isPhone && <AboutSection />}
    </div>
  )
}

function AppearanceSection() {
  const [choice, setChoice] = useState<Appearance>(appearance)
  return (
    <SettingsSection
      title="Appearance"
      footer={isDesktop ? 'To make everything bigger or smaller, use View › Zoom In and Zoom Out (⌘+ and ⌘−).' : 'To make everything bigger or smaller, use your browser’s zoom.'}
    >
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
    </SettingsSection>
  )
}

function ChatSection({ showsSendKey }: { showsSendKey: boolean }) {
  const preferences = useChatPreferences()
  const command = isAppleKeyboard() ? '⌘Return' : 'Ctrl+Return'
  return (
    <SettingsSection
      title="Chat"
      footer={`With routine results not in full, each one is a line you click to read. ${isDesktop ? 'Link previews are fetched by this Mac from each site a reply links to, which sees its address.' : 'Link previews are fetched by the server this page runs on from each site a reply links to, which sees the server’s address.'}${showsSendKey ? ' Shift-Return always adds a new line.' : ''}`}
    >
      <SettingsToggle label="Show routine results in full" checked={preferences.showsRoutineResults} onChange={(on) => preferences.set('showsRoutineResults', on)} />
      <SettingsToggle label="Show link previews" checked={preferences.showsLinkPreviews} onChange={(on) => preferences.set('showsLinkPreviews', on)} />
      {showsSendKey && (
        <SettingsPicker
          label="Send messages with"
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
