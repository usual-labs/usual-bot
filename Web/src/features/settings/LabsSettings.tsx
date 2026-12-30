/** Settings › Labs: what's being tried out. */
import { SettingsPicker, SettingsSection, SettingsToggle } from '@/features/settings/parts'
import { ReplyShadingSettings } from '@/features/settings/ReplyShadingSettings'
import { labsWords, type StatusPlace, statusPlaces, useLabs } from '@/model/settings/labs'

export function LabsSettings() {
  const labs = useLabs()
  return (
    <div className="flex flex-col gap-6">
      <ReplyShadingSettings />
      <SettingsSection title={labsWords.section}>
        <SettingsPicker label={labsWords.statusPlace} note={labsWords.statusPlaceNote} value={labs.statusPlace} onChange={(value) => labs.setStatusPlace(value as StatusPlace)} choices={[...statusPlaces]} />
      </SettingsSection>
      <SettingsSection title={labsWords.screenSection} footer={labsWords.footer}>
        <SettingsToggle label={labsWords.liveScreen} note={labsWords.liveScreenNote} checked={labs.liveScreen} onChange={(on) => labs.setLiveScreen(on)} />
      </SettingsSection>
    </div>
  )
}
