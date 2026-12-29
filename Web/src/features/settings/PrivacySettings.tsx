/**
 * Settings › Privacy & Security: the app lock, in the Mac app, and where Bots get more. Turning
 * the lock off asks first; turning it on doesn't, as the next lock asks anyway. A browser has nothing to
 * ask with, so it has no lock.
 */
import type { DesktopLockDelay } from '@shared/desktopMac'
import { SettingsNote, SettingsPicker, SettingsSection, SettingsToggle } from '@/features/settings/parts'
import { appLock } from '@/lib/appLock'
import { desktopMac } from '@/lib/desktop'
import { useModel } from '@/model/observable'

const delays: Array<{ value: DesktopLockDelay; label: string }> = [
  { value: 0, label: 'Immediately' },
  { value: 60, label: 'After 1 minute' },
  { value: 900, label: 'After 15 minutes' },
  { value: 3600, label: 'After 1 hour' }
]

export function PrivacySettings() {
  return (
    <div className="flex flex-col gap-6">
      <AppLockSection />
      <SettingsSection title="What Bots can use">
        <SettingsNote>A Bot’s computer and browser are set up from its own chat.</SettingsNote>
      </SettingsSection>
    </div>
  )
}

function AppLockSection() {
  const { state } = useModel(appLock)
  if (!state) return null
  const change = desktopMac?.lock?.change
  return (
    <SettingsSection
      title="App Lock"
      footer={
        <div className="flex flex-col gap-2">
          {!state.canAsk && !state.isOn && <p>Set a login password in System Settings to use the lock.</p>}
          <p>Quick Message and the menu bar lock too. Replies and queued messages carry on while it’s locked.</p>
          <p>Notifications still show what Bots say. Turn off Show previews in Notifications to hide it.</p>
        </div>
      }
    >
      <SettingsToggle
        label={state.method === 'touchID' ? 'Require Touch ID' : 'Require Password'}
        checked={state.isOn}
        disabled={state.isAsking || (!state.isOn && !state.canAsk)}
        onChange={(isOn) => void change?.({ isOn })}
      />
      {state.isOn && (
        <SettingsPicker
          label="Lock"
          value={String(state.delay)}
          choices={delays.map(({ value, label }) => ({ value: String(value), label }))}
          onChange={(value) => void change?.({ delay: Number(value) as DesktopLockDelay })}
        />
      )}
    </SettingsSection>
  )
}
