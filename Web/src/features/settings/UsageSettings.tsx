/**
 * Settings › Privacy › Help Improve Usual Bot, only in Usual Bot Desktop, whose own process sends it
 * (Desktop/src/usage.ts). The web client on your own server shares nothing, so it has no switch.
 */
import { featureWords, usageWords } from '@shared/usage'
import { useEffect, useState } from 'react'
import { Button } from '@/components/ui/button'
import { SettingsActions, SettingsNote, SettingsSection, SettingsToggle } from '@/features/settings/parts'
import { desktop } from '@/lib/desktop'

export function UsageSettings() {
  const [isOn, setOn] = useState<boolean | null>(null)
  const [isOpen, setOpen] = useState(false)
  useEffect(() => void desktop?.usage?.isOn().then(setOn, () => undefined), [])
  if (isOn === null) return null
  return (
    <SettingsSection title={usageWords.title} footer={isOpen ? usageWords.never : undefined}>
      <SettingsToggle label={usageWords.label} note={usageWords.note} checked={isOn} onChange={(on) => void desktop?.usage?.turn(on).then(setOn, () => undefined)} />
      <SettingsActions>
        <Button type="button" variant="outline" size="sm" aria-expanded={isOpen} onClick={() => setOpen(!isOpen)}>
          {isOpen ? 'Hide What’s Shared' : usageWords.shared}
        </Button>
      </SettingsActions>
      {isOpen && (
        <>
          <SettingsNote tone="ink">{usageWords.version}</SettingsNote>
          <SettingsNote tone="ink">{usageWords.used}</SettingsNote>
          <SettingsNote>{featureWords('mac').join(', ')}.</SettingsNote>
          <SettingsNote tone="ink">{usageWords.goes}</SettingsNote>
        </>
      )}
    </SettingsSection>
  )
}
