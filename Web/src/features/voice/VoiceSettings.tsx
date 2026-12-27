/**
 * Port of UsualUI/Settings/VoiceSettings.swift: dictation, the call engine, and the voice that
 * reads messages aloud. Kept per browser.
 *
 * The web has no speech recognizer of its own (docs/agents/web.md › Not on the web), so dictation
 * has no choice to make, and a call's Automatic picks Gateway where the Mac picks On-device. Read
 * Aloud speaks with the browser's voices, which this page lists as the browser gives them.
 */
import { Play, Square } from 'lucide-react'
import { useEffect, useState } from 'react'
import { Button } from '@/components/ui/button'
import { SettingsPicker, SettingsRow, SettingsSection } from '@/features/voice/SettingsParts'
import { readAloud, stopReadAloud, useReadAloud } from '@/features/voice/readAloud'
import { useModel } from '@/model/observable'
import { callSpeeds, voiceLanguages, voicePreferences, voicesFor, type CallEngineChoice } from '@/model/voice/callSettings'
import { microphoneUnavailable } from '@/model/voice/microphone'
import { BrowserVoice } from '@/model/voice/readAloud'
import { isDesktop } from '@/lib/desktop'

const sampleId = 'settings-voice-sample'
const sample = 'This is how your Bots’ messages sound when you choose Read Aloud.'

/** The browser's voices, as they arrive: most browsers load them after the page. */
export function useBrowserVoices(): SpeechSynthesisVoice[] {
  const [voices, setVoices] = useState<SpeechSynthesisVoice[]>(() => (BrowserVoice.isAvailable ? window.speechSynthesis.getVoices() : []))
  useEffect(() => {
    if (!BrowserVoice.isAvailable) return
    const update = () => setVoices(window.speechSynthesis.getVoices())
    window.speechSynthesis.addEventListener('voiceschanged', update)
    update()
    return () => window.speechSynthesis.removeEventListener('voiceschanged', update)
  }, [])
  return voices
}

export function VoiceSettings() {
  const preferences = useModel(voicePreferences)
  const voices = useBrowserVoices()
  const { readingId } = useReadAloud()
  const microphone = microphoneUnavailable()
  const engine = preferences.engine
  const matching = voicesFor(preferences.effectiveLanguage, voices)
  const playing = readingId === sampleId

  return (
    <div className="flex flex-col gap-6">
      <SettingsSection
        title="Dictation"
        footer="Your voice goes to the Bot’s gateway, which sends it to whatever speech-to-text it’s set up with. That may be a paid service. Words appear as you speak if the gateway can stream them, otherwise when you stop. Browsers don’t offer Usual Bot speech recognition of their own, so there’s no on-device choice here."
      >
        <SettingsRow label="Speech to text">
          <span className="text-secondary-ink">Gateway</span>
        </SettingsRow>
        {microphone && (
          <p role="note" className="px-3.5 py-2.5 text-[13px] leading-snug text-danger">
            {microphone}
          </p>
        )}
      </SettingsSection>

      <SettingsSection
        title="Voice calls"
        footer={
          engine === 'gateway'
            ? 'Your voice goes to the Bot’s gateway, which hears and answers you with the speech-to-text and text-to-speech it’s set up with. Those may be paid services. Its voice and speed are set in Hermes. You can also change this inside a call.'
            : 'Automatic uses GPT-Live when the Bot’s gateway is set to it, and Gateway otherwise: the Bot’s own speech providers, which may cost money. GPT-Live requires an OpenAI key on your gateway; OpenAI bills the minutes. You can also change this inside a call.'
        }
      >
        <SettingsPicker
          label="Call engine"
          value={engine}
          onChange={(value) => (preferences.engine = value as CallEngineChoice)}
          choices={[
            { value: '', label: 'Automatic' },
            { value: 'gateway', label: 'Gateway' },
            { value: 'gpt-live', label: 'GPT-Live' }
          ]}
        />
      </SettingsSection>

      <SettingsSection
        title="Read Aloud"
        footer={
          isDesktop
            ? BrowserVoice.isAvailable
              ? 'Read Aloud uses this Mac’s voices. Gateway and GPT-Live voices are set on the gateway.'
              : 'This Mac has no voices to read messages aloud with.'
            : BrowserVoice.isAvailable
              ? 'Read Aloud uses this browser’s voices. Voices marked “online” send the words to the browser maker’s speech service. Gateway and GPT-Live voices are set on the gateway.'
              : 'This browser has no voices to read messages aloud with. Try another browser.'
        }
      >
        <SettingsPicker
          label="Language"
          value={preferences.language}
          onChange={(value) => (preferences.language = value)}
          disabled={!voices.length}
          choices={[{ value: '', label: 'Follow Browser' }, ...voiceLanguages(voices).map((language) => ({ value: language.tag, label: language.name }))]}
        />
        <SettingsPicker
          label="Voice"
          value={preferences.voice}
          onChange={(value) => (preferences.voice = value)}
          disabled={!matching.length}
          choices={[
            { value: '', label: 'Best available' },
            ...matching.map((voice) => ({ value: voice.voiceURI, label: voice.localService ? voice.name : `${voice.name} (online)` }))
          ]}
        />
        <SettingsPicker
          label="Speaking speed"
          value={String(preferences.speed)}
          onChange={(value) => (preferences.speed = Number(value))}
          choices={callSpeeds.map((speed) => ({ value: String(speed), label: `${speed}×` }))}
        />
        <SettingsRow label="Sample">
          <Button type="button" variant="ghost" size="sm" disabled={!BrowserVoice.isAvailable} onClick={() => (playing ? stopReadAloud() : readAloud(sample, sampleId))}>
            {playing ? <Square aria-hidden="true" /> : <Play aria-hidden="true" />}
            {playing ? 'Stop' : 'Play'}
          </Button>
        </SettingsRow>
      </SettingsSection>
    </div>
  )
}
