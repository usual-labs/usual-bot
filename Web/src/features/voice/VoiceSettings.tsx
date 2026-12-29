/**
 * One voice and one speech-to-text for every Bot, the call engine, push to talk, and this device's
 * microphone and the voice it reads aloud with.
 *
 * A page alone, as in development, has no speech recognizer, so there it has no On-device choice for
 * dictation or calls: both go through the gateway, and the page says so. The Mac app has the Mac's.
 */
import { Play, Square } from 'lucide-react'
import { useEffect, useState, type ReactNode } from 'react'
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle
} from '@/components/ui/alert-dialog'
import { Button } from '@/components/ui/button'
import { DeviceVoicePicker, SpeechLanguagePicker, useMacSpeech } from '@/features/voice/MacSpeechPickers'
import { PushToTalkSettings } from '@/features/settings/PushToTalkSettings'
import { useIsPhone } from '@/features/shell/navigation'
import { SettingsPicker, SettingsRow, SettingsSection } from '@/features/voice/SettingsParts'
import { desktop } from '@/lib/desktop'
import { readAloud, stopReadAloud, useReadAloud } from '@/features/voice/readAloud'
import type { GatewayModel } from '@/model/gateway/GatewayModel'
import { useModel } from '@/model/observable'
import { useActiveGateway } from '@/model/react'
import { allBotsVoice, type VoiceBot } from '@/model/voice/allBotsVoice'
import { callEngines, callSpeeds, ownCallEngines, speedLabel, voiceLanguages, voicePreferences, voicesFor, type CallEngineChoice } from '@/model/voice/callSettings'
import { macSpeech } from '@/model/voice/macSpeech'
import { microphoneUnavailable } from '@/model/voice/microphone'
import { BrowserVoice } from '@/model/voice/readAloud'
import { dictationProviders, displayProvider, displayVoice, namedBots } from '@/model/voice/voiceConfig'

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
  const gateway = useActiveGateway()
  const preferences = useModel(voicePreferences)
  const voices = useBrowserVoices()
  const { readingId } = useReadAloud()
  const matching = voicesFor(preferences.effectiveLanguage, voices)
  const playing = readingId === sampleId
  const mac = useMacSpeech()
  const isPhone = useIsPhone()
  const microphones = useMicrophones()

  return (
    <div className="flex flex-col gap-6">
      {gateway && <EveryBotsVoice gateway={gateway} />}

      <SettingsSection
        title="Voice calls"
        footer={mac ? 'Automatic uses GPT-Live when your gateway has it, otherwise On-device.' : 'Automatic uses GPT-Live when your gateway has it, otherwise Gateway. Either may cost money.'}
      >
        <SettingsPicker label="Call engine" value={preferences.engine} onChange={(value) => (preferences.engine = value as CallEngineChoice)} choices={mac ? ownCallEngines : callEngines} />
        {mac && <SpeechLanguagePicker mac={mac} first="Follow System" />}
      </SettingsSection>

      {/* It needs a keyboard. */}
      {(desktop || !isPhone) && <PushToTalkSettings />}

      <SettingsSection title="On this Mac" footer={mac ? 'Read Aloud and On-device calls speak with this voice. On-device dictation and calls hear the microphone chosen in System Settings.' : deviceVoiceFooter()}>
        {microphones.length > 0 && (
          <SettingsPicker
            label="Microphone"
            value={microphones.some((device) => device.deviceId === preferences.microphone) ? preferences.microphone : ''}
            onChange={(value) => (preferences.microphone = value)}
            choices={[{ value: '', label: 'System Setting' }, ...microphones.filter((device) => device.deviceId && device.deviceId !== 'default').map((device, index) => ({ value: device.deviceId, label: device.label || `Microphone ${index + 1}` }))]}
          />
        )}
        {mac ? (
          <DeviceVoicePicker mac={mac} label="Device voice" />
        ) : (
          <>
            <SettingsPicker
              label="Language"
              value={preferences.language}
              onChange={(value) => (preferences.language = value)}
              disabled={!voices.length}
              choices={[{ value: '', label: 'Follow System' }, ...voiceLanguages(voices).map((language) => ({ value: language.tag, label: language.name }))]}
            />
            <SettingsPicker
              label="Device voice"
              value={preferences.voice}
              onChange={(value) => (preferences.voice = value)}
              disabled={!matching.length}
              choices={[{ value: '', label: 'Best available' }, ...matching.map((voice) => ({ value: voice.voiceURI, label: voice.localService ? voice.name : `${voice.name} (online)` }))]}
            />
          </>
        )}
        <SettingsRow label="Sample">
          <Button type="button" variant="ghost" size="sm" disabled={!mac && !BrowserVoice.isAvailable} onClick={() => (playing ? stopReadAloud() : readAloud(sample, sampleId))}>
            {playing ? <Square aria-hidden="true" /> : <Play aria-hidden="true" />}
            {playing ? 'Stop' : 'Play'}
          </Button>
        </SettingsRow>
      </SettingsSection>
    </div>
  )
}

/** The microphones, once the page may name them: before the first recording a browser hides their names. */
function useMicrophones(): MediaDeviceInfo[] {
  const [devices, setDevices] = useState<MediaDeviceInfo[]>([])
  useEffect(() => {
    const media = typeof navigator !== 'undefined' ? navigator.mediaDevices : undefined
    if (!media?.enumerateDevices) return
    const look = () =>
      void media.enumerateDevices().then(
        (all) => setDevices(all.filter((device) => device.kind === 'audioinput' && device.label)),
        () => undefined
      )
    look()
    media.addEventListener('devicechange', look)
    return () => media.removeEventListener('devicechange', look)
  }, [])
  return devices
}

function deviceVoiceFooter(): string {
  if (!BrowserVoice.isAvailable) return 'This Mac has no voices to read messages aloud with.'
  return 'Read Aloud uses this voice.'
}

type Kind = 'voice' | 'dictation'

/** Dictation's first choice in the app: no provider's name, so none can be it. */
const thisMac = 'this-mac'

/** One choice for every Bot, written to each one's own settings on the gateway. */
function EveryBotsVoice({ gateway }: { gateway: GatewayModel }) {
  const voice = useModel(allBotsVoice(gateway))
  const preferences = useModel(voicePreferences)
  const isOnline = gateway.isDemo || gateway.onlineLink !== null
  const [confirming, setConfirming] = useState<Kind | null>(null)
  const microphone = microphoneUnavailable()
  const canWrite = isOnline && voice.writing === null
  // Reads again when the gateway comes back.
  useEffect(() => void voice.refresh(), [voice, isOnline])

  const spoken = voice.spoken?.voice ?? 'en-US-AriaNeural'
  const dictation = voice.dictation ?? ''
  const hearsItself = macSpeech !== null && preferences.dictation === ''
  // In the app a provider's choice waits for the gateway by itself, as this Mac's needs none.
  const offline = macSpeech !== null && !isOnline
  const automatic = voice.offersAutomaticDictation || (dictation === '' && !hearsItself) ? [{ value: '', label: 'Gateway, Automatic', disabled: offline }] : []
  const providers = [...new Set([...dictationProviders, ...(dictation ? [dictation] : [])])]
  return (
    <SettingsSection title="Voice and dictation" footer={`Every Bot speaks and hears with these.${hearsItself ? '' : ' Your voice goes to your gateway’s speech-to-text, which may cost money.'}`}>
      <SettingsPicker
        label="Voice"
        value={spoken}
        onChange={(choice) => void voice.setVoice(choice)}
        disabled={!canWrite}
        choices={(voice.voiceChoices.includes(spoken) ? voice.voiceChoices : [spoken, ...voice.voiceChoices]).map((choice) => ({ value: choice, label: displayVoice(choice) }))}
      />
      <Differs bots={voice.voiceDiffers} kind="voice" disabled={!canWrite} onUse={() => setConfirming('voice')} />
      <SettingsPicker label="Speed" value={String(preferences.speed)} onChange={(value) => (preferences.speed = Number(value))} choices={callSpeeds.map((speed) => ({ value: String(speed), label: speedLabel(speed) }))} />
      <SettingsPicker
        label="Dictation"
        value={hearsItself ? thisMac : dictation}
        onChange={(choice) => {
          if (macSpeech) preferences.dictation = choice === thisMac ? '' : 'gateway'
          // Automatic can't be written back once a provider is set, so choosing it writes nothing.
          if (choice && choice !== thisMac) void voice.setDictation(choice)
        }}
        disabled={macSpeech ? voice.writing !== null : !canWrite}
        choices={[
          ...(macSpeech ? [{ value: thisMac, label: 'On this Mac' }] : []),
          ...automatic,
          ...providers.map((provider) => ({ value: provider, label: `Gateway, ${displayProvider(provider)}`, disabled: offline }))
        ]}
      />
      <Differs bots={voice.dictationDiffers} kind="dictation" disabled={!canWrite} onUse={() => setConfirming('dictation')} />
      {voice.unread.map((bot) => (
        <Line key={bot.profile}>Couldn’t read {bot.name}’s settings.</Line>
      ))}
      {voice.writing && (
        <Line live>
          Setting for {voice.writing.current} of {voice.writing.total} Bots
        </Line>
      )}
      {voice.lastWrite && (
        <div className="flex flex-col items-start gap-1.5 px-3.5 py-2.5 text-[13.5px]" role="alert">
          <span className="text-ink">{voice.lastWrite.summary}</span>
          <Button type="button" variant="secondary" size="sm" disabled={!canWrite} onClick={() => void voice.tryAgain()}>
            Try Again
          </Button>
          {voice.lastWrite.failures.map(({ bot, line }) => (
            <span key={bot.profile} className="text-secondary-ink">
              {line}
            </span>
          ))}
        </div>
      )}
      {!isOnline && <Line>Offline. Change voices when the gateway is back.</Line>}
      {microphone && <Line>{microphone}</Line>}
      <AlertDialog open={confirming !== null} onOpenChange={(open) => !open && setConfirming(null)}>
        <AlertDialogContent size="sm">
          <AlertDialogHeader>
            <AlertDialogTitle>
              {confirming === 'dictation'
                ? `${namedBots(voice.dictationDiffers)} will use ${dictation ? displayProvider(dictation) : 'Automatic'} too.`
                : `${namedBots(voice.voiceDiffers)} will use ${displayVoice(spoken)} too.`}
            </AlertDialogTitle>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction onClick={() => void (confirming === 'dictation' ? voice.useDictationForAll() : voice.useVoiceForAll())}>Use for All</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </SettingsSection>
  )
}

/** "Atlas and Ops use another voice." with Use for All. */
function Differs({ bots, kind, disabled, onUse }: { bots: readonly VoiceBot[]; kind: Kind; disabled: boolean; onUse: () => void }) {
  if (!bots.length) return null
  return (
    <div className="flex flex-col items-start gap-1.5 px-3.5 py-2.5 text-[13.5px] text-secondary-ink">
      <span>
        {namedBots(bots)} {bots.length === 1 ? 'uses' : 'use'} another {kind}.
      </span>
      <Button type="button" variant="secondary" size="sm" disabled={disabled} onClick={onUse} aria-label={`Use this ${kind} for all Bots`}>
        Use for All
      </Button>
    </div>
  )
}

function Line({ children, live = false }: { children: ReactNode; live?: boolean }) {
  return (
    <p className="px-3.5 py-2.5 text-[13.5px] leading-snug text-secondary-ink" role={live ? 'status' : undefined}>
      {children}
    </p>
  )
}
