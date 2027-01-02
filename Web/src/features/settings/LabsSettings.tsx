/** Settings › Labs: what's being tried out, in one list. */
import { useChatPreferences } from '@/features/settings/chatPreferences'
import { SettingsPicker, SettingsSection, SettingsToggle } from '@/features/settings/parts'
import { ReplyShadingRows } from '@/features/settings/ReplyShadingSettings'
import { labsWords, type PopupLook, popupLooks, type StatusPlace, statusPlaces, useLabs } from '@/model/settings/labs'

export function LabsSettings() {
  const labs = useLabs()
  const chats = useChatPreferences()
  return (
    <SettingsSection title={labsWords.section} heading={labsWords.heading}>
      <SettingsPicker label={labsWords.statusPlace} sync="statusPlace" value={labs.statusPlace} onChange={(value) => labs.setStatusPlace(value as StatusPlace)} choices={[...statusPlaces]} />
      <SettingsToggle label={labsWords.replyBubbles} sync="replyBubbles" checked={labs.replyBubbles} onChange={(on) => labs.setReplyBubbles(on)} />
      <SettingsToggle label={labsWords.clearBox} sync="clearBox" note={labsWords.clearBoxNote} checked={labs.clearBox} onChange={(on) => labs.setClearBox(on)} />
      <SettingsPicker label={labsWords.popupLook} sync="popupLook" value={labs.popupLook} onChange={(value) => labs.setPopupLook(value as PopupLook)} choices={[...popupLooks]} />
      <SettingsToggle label={labsWords.routineCalendar} sync="routineCalendar" checked={labs.routineCalendar} onChange={(on) => labs.setRoutineCalendar(on)} />
      <SettingsToggle label={labsWords.liveScreen} note={labsWords.liveScreenNote} checked={labs.liveScreen} onChange={(on) => labs.setLiveScreen(on)} />
      <SettingsToggle label={labsWords.artifactWakes} note={labsWords.artifactWakesNote} checked={labs.artifactWakes} onChange={(on) => labs.setArtifactWakes(on)} />
      <SettingsToggle label={labsWords.xPosts} sync="xPosts" note={labsWords.xPostsNote('Mac')} checked={chats.showsXPosts} onChange={(on) => chats.set('showsXPosts', on)} />
      <ReplyShadingRows />
    </SettingsSection>
  )
}
