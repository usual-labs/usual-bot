/** How calls and Read Aloud sound here, as rows: in Settings › Voice, and in a call's own settings. */
import { useEffect, useState } from 'react'
import { useModel } from '@/model/observable'
import { type CallEngineChoice, callSpeeds, speedLabel, voiceLanguages, voicePreferences, voicesFor } from '@/model/voice/callSettings'
import { Picker } from '../kit/rows'
import { languageName } from '../phone/languages'

const engines: Array<{ value: CallEngineChoice; label: string; detail: string; about: string }> = [
  { value: '', label: 'Automatic', detail: 'GPT-Live if your gateway is set to it, or else this iPhone', about: 'GPT-Live when the Bot’s gateway is set to it. Otherwise your voice stays on this iPhone.' },
  { value: 'apple', label: 'On-device', detail: 'Your voice stays on this iPhone', about: 'Your voice stays on this iPhone, and the Bot answers in one of its voices.' },
  { value: 'gateway', label: 'Gateway', detail: 'The Bot’s own speech on Hermes', about: 'Your voice goes to the Bot’s own speech settings on Hermes, and it may cost money.' },
  { value: 'gpt-live', label: 'GPT-Live', detail: 'OpenAI’s voice, billed by the minute', about: 'OpenAI’s voice talks with you and hands work to the Bot. It bills by the minute.' }
]

export const engineAbout = (choice: CallEngineChoice) => engines.find(({ value }) => value === choice)!.about

export function EngineRow({ onChange }: { onChange?: () => void }) {
  const preferences = useModel(voicePreferences)
  return (
    <Picker
      label="Call engine"
      value={preferences.engine || 'automatic'}
      options={engines.map(({ value, label, detail }) => ({ value: value || 'automatic', label, detail }))}
      onChange={(next) => {
        preferences.engine = next === 'automatic' ? '' : (next as CallEngineChoice)
        onChange?.()
      }}
    />
  )
}

export function LanguageRow() {
  const preferences = useModel(voicePreferences)
  const voices = useVoices()
  const languages = voiceLanguages(voices)
    .map(({ tag }) => ({ value: tag, label: languageName(tag) }))
    .sort((a, b) => a.label.localeCompare(b.label))
  return <Picker label="Language" value={preferences.language || 'system'} options={[{ value: 'system', label: 'Follow System' }, ...languages]} onChange={(next) => (preferences.language = next === 'system' ? '' : next)} />
}

export function VoiceRow() {
  const preferences = useModel(voicePreferences)
  const voices = voicesFor(preferences.effectiveLanguage, useVoices())
  const chosen = voices.some((voice) => voice.voiceURI === preferences.voice) ? preferences.voice : 'best'
  return <Picker label="Voice" value={chosen} options={[{ value: 'best', label: 'Best Available' }, ...voices.map((voice) => ({ value: voice.voiceURI, label: voice.name }))]} onChange={(next) => (preferences.voice = next === 'best' ? '' : next)} />
}

export function SpeedRow() {
  const preferences = useModel(voicePreferences)
  return <Picker label="Speed" value={String(preferences.speed)} options={callSpeeds.map((step) => ({ value: String(step), label: speedLabel(step) }))} onChange={(next) => (preferences.speed = Number(next))} />
}

/** iOS's voices, once it has listed them. */
function useVoices(): SpeechSynthesisVoice[] {
  const speech = globalThis.speechSynthesis as SpeechSynthesis | undefined
  const [voices, setVoices] = useState(() => speech?.getVoices() ?? [])
  useEffect(() => {
    if (!speech) return
    const update = () => setVoices(speech.getVoices())
    speech.addEventListener('voiceschanged', update)
    update()
    return () => speech.removeEventListener('voiceschanged', update)
  }, [speech])
  return voices
}
