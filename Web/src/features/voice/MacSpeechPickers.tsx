/**
 * The device voice and language of UsualUI/Settings/VoiceSettings.swift and UsualUI/Call/CallPanels.swift,
 * in Usual Bot Desktop: the Mac's own voices, and the languages its speech recognition knows.
 */
import { useEffect } from 'react'
import { SettingsPicker } from '@/features/voice/SettingsParts'
import { useModel } from '@/model/observable'
import { voicePreferences } from '@/model/voice/callSettings'
import { type MacSpeech, macSpeech } from '@/model/voice/macSpeech'

/** The Mac's speech, with what's installed read again when you come back from System Settings. `null` outside the app. */
export function useMacSpeech(): MacSpeech | null {
  const mac = useModel(macSpeech)
  useEffect(() => {
    if (!mac) return
    const load = () => void mac.load()
    load()
    window.addEventListener('focus', load)
    return () => window.removeEventListener('focus', load)
  }, [mac])
  return mac
}

export function DeviceVoicePicker({ mac, label }: { mac: MacSpeech; label: string }) {
  const preferences = useModel(voicePreferences)
  return (
    <SettingsPicker
      label={label}
      value={preferences.voice}
      onChange={(value) => (preferences.voice = value)}
      choices={[{ value: '', label: 'Best available' }, ...mac.voicesFor(preferences.language).map(({ id, name }) => ({ value: id, label: name }))]}
    />
  )
}

/** The language an on-device call hears and answers in, and Read Aloud reads in. A new one starts with its best voice. */
export function SpeechLanguagePicker({ mac, first }: { mac: MacSpeech; first: string }) {
  const preferences = useModel(voicePreferences)
  return (
    <SettingsPicker
      label="Language"
      value={preferences.language}
      onChange={(value) => (preferences.language = value)}
      choices={[{ value: '', label: first }, ...(mac.lists?.languages ?? []).map(({ tag, name }) => ({ value: tag, label: name }))]}
    />
  )
}
