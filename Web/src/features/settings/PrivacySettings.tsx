/**
 * Port of UsualUI/Settings/PrivacySettings.swift: Settings › Privacy's app lock, in Usual Bot
 * Desktop, and Share Anonymous Usage. Turning the lock off asks first; turning it on doesn't, as the
 * next lock asks anyway. A browser has nothing to ask with and shares nothing, so it has no such page.
 */
import type { DesktopLockDelay } from '@shared/desktopTrials'
import { SettingsPicker, SettingsSection, SettingsToggle } from '@/features/settings/parts'
import { UsageSettings } from '@/features/settings/UsageSettings'
import { appLock } from '@/lib/appLock'
import { desktopTrials } from '@/lib/desktop'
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
      <AppLockSettings />
      <UsageSettings />
    </div>
  )
}

function AppLockSettings() {
  const { state } = useModel(appLock)
  if (!state) return null
  const change = desktopTrials?.lock?.change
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
