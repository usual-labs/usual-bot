/** Settings › Voice: how every Bot speaks and hears you, what a call runs on, and the voice that reads messages aloud. */
import { useEffect, useState } from 'react'
import type { GatewayModel } from '@/model/gateway/GatewayModel'
import { useModel } from '@/model/observable'
import { useActiveGateway } from '@/model/react'
import { allBotsVoice, type VoiceBot } from '@/model/voice/allBotsVoice'
import { callSpeeds, voiceLanguages, voicePreferences, voicesFor } from '@/model/voice/callSettings'
import { dictationProviders, displayProvider, displayVoice, namedBots } from '@/model/voice/voiceConfig'
import { type EngineName, engines } from '../call/current'
import { dictationEars, setDictationEars } from '../composer/useDictation'
import { confirm } from '../kit/dialogs'
import { RowButton, TryAgain } from '../kit/more'
import { Busy, Group, Note, PageScroll, Picker, Row } from '../kit/rows'
import { phoneChoices } from '../phone/choices'
import { languageName } from '../phone/languages'

export function VoicePage() {
  const gateway = useActiveGateway()
  return (
    <PageScroll>
      {gateway && <BotVoices key={gateway.id} gateway={gateway} />}
      <Calls />
    </PageScroll>
  )
}

type Ears = 'phone' | 'automatic' | `gateway.${string}`

function BotVoices({ gateway }: { gateway: GatewayModel }) {
  const voice = useModel(allBotsVoice(gateway))
  const [here, setHere] = useState(dictationEars)
  const online = gateway.isDemo || gateway.linkState.kind === 'online'
  useEffect(() => {
    if (online) void voice.refresh()
  }, [voice, online])
  const { spoken, dictation, writing, lastWrite } = voice
  const isHeld = !online || writing !== null
  const chosen: Ears = here === 'phone' ? 'phone' : dictation ? `gateway.${dictation}` : 'automatic'
  const providers = [...new Set([...dictationProviders, ...(dictation ? [dictation] : [])])]
  const hear = (next: Ears) => {
    const place = next === 'phone' ? 'phone' : 'gateway'
    setDictationEars(place)
    setHere(place)
    // Automatic can't be written back once a provider is set, so it writes nothing.
    if (next.startsWith('gateway.')) void voice.setDictation(next.slice('gateway.'.length))
  }
  const useForAll = async (what: 'voice' | 'dictation') => {
    const [bots, name] = what === 'voice' ? [voice.voiceDiffers, displayVoice(spoken?.voice ?? '')] : [voice.dictationDiffers, dictation ? displayProvider(dictation) : 'Automatic']
    if (await confirm({ title: `${namedBots(bots)} will use ${name} too.`, action: 'Use for All' })) await (what === 'voice' ? voice.useVoiceForAll() : voice.useDictationForAll())
  }
  const differs = (bots: VoiceBot[], what: 'voice' | 'dictation') =>
    bots.length > 0 && (
      <Row
        label={`${namedBots(bots)} ${bots.length === 1 ? 'uses' : 'use'} another ${what}.`}
        trailing={(what === 'voice' || dictation) && <RowButton title="Use for All" label={`Use this ${what} for all Bots`} disabled={isHeld} onPress={() => void useForAll(what)} />}
      />
    )
  return (
    <Group title="Voice and Dictation" footer={`Every Bot speaks and hears with these.${here === 'gateway' ? ' Your voice goes to your gateway’s speech-to-text, which may cost money.' : ''}`}>
      {spoken ? <Picker label="Voice" value={spoken.voice} disabled={isHeld} options={voice.voiceChoices.map((value) => ({ value, label: displayVoice(value) }))} onChange={(next) => void voice.setVoice(next)} /> : online && voice.unread.length === 0 && <Busy label="Reading your Bots’ voices…" />}
      {differs(voice.voiceDiffers, 'voice')}
      <Picker<Ears>
        label="Dictation"
        value={chosen}
        disabled={writing !== null}
        options={[
          { value: 'phone', label: 'On-device' },
          ...(online && (voice.offersAutomaticDictation || chosen === 'automatic') ? [{ value: 'automatic' as const, label: 'Gateway, Automatic' }] : []),
          ...(online || chosen !== 'phone' ? providers.map((value) => ({ value: `gateway.${value}` as const, label: `Gateway, ${displayProvider(value)}` })) : [])
        ]}
        onChange={hear}
      />
      {here === 'gateway' && differs(voice.dictationDiffers, 'dictation')}
      {voice.unread.map((bot) => (
        <Note key={bot.profile}>Couldn’t read {bot.name}’s settings.</Note>
      ))}
      {writing && <Busy label={`Setting for ${writing.current} of ${writing.total} Bots`} />}
      {lastWrite && <Row label={lastWrite.summary} detail={lastWrite.failures.map(({ line }) => line).join('\n')} />}
      {lastWrite && online && <TryAgain run={() => voice.tryAgain()} />}
      {!online && <Note>You’re offline. Change voices when the gateway is back.</Note>}
    </Group>
  )
}

function Calls() {
  const { callEngine } = useModel(phoneChoices)
  const preferences = useModel(voicePreferences)
  const voices = useVoices()
  const mine = voicesFor(preferences.effectiveLanguage, voices)
  const speed = callSpeeds.find((step) => step === preferences.speed) ?? 1
  return (
    <>
      <Group title="Voice Calls" footer={engines.find((engine) => engine.name === callEngine)?.about ?? 'You choose as each call starts.'}>
        <Picker label="Call engine" value={callEngine ?? 'ask'} options={[{ value: 'ask', label: 'Ask Each Time' }, ...engines.map((engine) => ({ value: engine.name, label: engine.title }))]} onChange={(next) => (phoneChoices.callEngine = next === 'ask' ? null : (next as EngineName))} />
      </Group>
      <Group title="On This iPhone" footer="For On-device calls and Read Aloud. iOS has more voices in Settings › Accessibility › Read & Speak.">
        <Picker
          label="Language"
          value={preferences.language || 'system'}
          options={[
            { value: 'system', label: 'Follow System' },
            ...voiceLanguages(voices)
              .map(({ tag }) => ({ value: tag, label: languageName(tag) }))
              .sort((a, b) => a.label.localeCompare(b.label))
          ]}
          onChange={(next) => (preferences.language = next === 'system' ? '' : next)}
        />
        <Picker label="Voice" value={mine.some((voice) => voice.voiceURI === preferences.voice) ? preferences.voice : 'best'} options={[{ value: 'best', label: 'Best Available' }, ...mine.map((voice) => ({ value: voice.voiceURI, label: voice.name }))]} onChange={(next) => (preferences.voice = next === 'best' ? '' : next)} />
        <Picker label="Speed" value={String(speed)} options={callSpeeds.map((step) => ({ value: String(step), label: `${step}×` }))} onChange={(next) => (preferences.speed = Number(next))} />
      </Group>
    </>
  )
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
