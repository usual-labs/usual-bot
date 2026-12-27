/**
 * Port of UsualUI/Settings/FeatureFlags.swift's `LabsSection`: a switch for each feature being tried
 * out here, off until you turn it on; nothing when there are none. To add one: a key in
 * `chatPreferences.ts`, a row here, and `useChatPreferences()` where the feature reads it.
 */
import { useChatPreferences } from '@/features/settings/chatPreferences'
import { SettingsSection, SettingsToggle } from '@/features/settings/parts'
import { useIsPhone } from '@/features/shell/navigation'

export function LabsSettings() {
  const preferences = useChatPreferences()
  // The rail is the wide page's; a phone has Go To.
  if (useIsPhone()) return null
  return (
    <SettingsSection title="Labs" footer="Features being tried out. They may change or go away.">
      <SettingsToggle
        label="Show an outline beside long chats"
        note="A rail marks each day and your messages. Click one to go there."
        checked={preferences.showsOutline}
        onChange={(on) => preferences.set('showsOutline', on)}
      />
    </SettingsSection>
  )
}
