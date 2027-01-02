import { useEffect, useMemo } from 'react'
import { AppState } from 'react-native'
import { local } from '@/lib/storage'
import type { GatewayModel } from '@/model/gateway/GatewayModel'
import { useModel } from '@/model/observable'
import { Dictation, type DictationState } from '@/model/voice/dictation'
import { labs } from '@/model/settings/labs'
import { voiceServices } from '@/model/voice/services'
import { stopwatch, watch } from '@/model/watch/watch'
import { calls } from '../call/current'
import { askToHear, onDeviceTranscriber } from '../phone/onDeviceWords'
import { PhoneMicrophone } from '../phone/microphone'
import { openPhoneSocket } from '../phone/openSocket'
import { tinyEars, tinyTranscriber } from '../phone/tinyEars'
import type { BoxText } from './boxText'

const key = 'dictation'
export type Ears = 'phone' | 'gateway'
export const dictationEars = (): Ears => (local.get(key) === 'gateway' ? 'gateway' : 'phone')
export const setDictationEars = (ears: Ears) => local.set(key, ears === 'gateway' ? ears : null)

/** Whose ears the next take has: TinyASR's while Settings › Labs has it on and it's downloaded. */
export function earsNow(): Ears | 'tiny' {
  if (tinyEars.isReady) return 'tiny'
  // This phone speaks another language since, or the download broke off.
  if (labs.tinyDictation) void tinyEars.fetch()
  return dictationEars()
}

/** The message box's dictation: into its text, with the phone's ears or the Bot's own on Hermes (`profile`; the gateway's own in a room). */
export function useDictation(gateway: GatewayModel, profile: string | null, text: BoxText) {
  const dictation = useMemo(() => {
    // One take's, though a download may be done meanwhile.
    let ears: ReturnType<typeof earsNow> = 'phone'
    const made = new Dictation(
      () => {
        ears = earsNow()
        return ears === 'tiny' ? tinyTranscriber : ears === 'phone' ? onDeviceTranscriber : voiceServices(gateway, openPhoneSocket).transcriber
      },
      async (options) => {
        const microphone = await PhoneMicrophone.open({ ...options, record: options.record && ears === 'gateway' })
        try {
          if (ears === 'phone') await askToHear()
          return microphone
        } catch (error) {
          microphone.close()
          throw error
        }
      }
    )
    watchDictation(made, () => ears)
    return made
  }, [gateway])
  useEffect(() => () => dictation.leave(), [dictation, text.key])
  // iOS lets the app keep the microphone for calls: without this it would go on listening off screen.
  useEffect(() => {
    const away = AppState.addEventListener('change', (state) => state === 'background' && dictation.stop())
    return () => away.remove()
  }, [dictation])
  useModel(dictation)
  return {
    dictation,
    /** `false` when a call has the microphone. */
    start(): boolean {
      if (calls.current) return false
      dictation.start(text.read(), profile, text.read, text.write)
      return true
    }
  }
}

function watchDictation(dictation: Dictation, ears: () => string) {
  let last: DictationState['kind'] = 'idle'
  let ms = stopwatch()
  dictation.subscribe(() => {
    const { kind } = dictation.state
    if (kind === last) return
    watch('dictation.state', { now: kind, before: last, ms: ms(), ears: ears() })
    if (dictation.state.kind === 'failed') watch('problem.dictation', { words: dictation.state.message })
    last = kind
    ms = stopwatch()
  })
}
