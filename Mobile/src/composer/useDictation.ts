import { useEffect, useMemo } from 'react'
import { AppState } from 'react-native'
import { local } from '@/lib/storage'
import type { GatewayModel } from '@/model/gateway/GatewayModel'
import { useModel } from '@/model/observable'
import { Dictation, type DictationState } from '@/model/voice/dictation'
import { voiceServices } from '@/model/voice/services'
import { stopwatch, watch } from '@/model/watch/watch'
import { calls } from '../call/current'
import { askToHear, onDeviceTranscriber } from '../phone/onDeviceWords'
import { PhoneMicrophone } from '../phone/microphone'
import { openPhoneSocket } from '../phone/openSocket'
import type { BoxText } from './boxText'

const key = 'dictation'
export type Ears = 'phone' | 'gateway'
export const dictationEars = (): Ears => (local.get(key) === 'gateway' ? 'gateway' : 'phone')
export const setDictationEars = (ears: Ears) => local.set(key, ears === 'gateway' ? ears : null)

/** The message box's dictation: into its text, with the phone's ears or the Bot's own on Hermes (`profile`; the gateway's own in a room). */
export function useDictation(gateway: GatewayModel, profile: string | null, text: BoxText) {
  const dictation = useMemo(() => {
    const made = new Dictation(
      () => (dictationEars() === 'phone' ? onDeviceTranscriber : voiceServices(gateway, openPhoneSocket).transcriber),
      async (options) => {
        const isPhones = dictationEars() === 'phone'
        const microphone = await PhoneMicrophone.open({ ...options, record: options.record && !isPhones })
        try {
          if (isPhones) await askToHear()
          return microphone
        } catch (error) {
          microphone.close()
          throw error
        }
      }
    )
    watchDictation(made)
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

function watchDictation(dictation: Dictation) {
  let last: DictationState['kind'] = 'idle'
  let ms = stopwatch()
  dictation.subscribe(() => {
    const { kind } = dictation.state
    if (kind === last) return
    watch('dictation.state', { now: kind, before: last, ms: ms(), ears: dictationEars() })
    if (dictation.state.kind === 'failed') watch('problem.dictation', { words: dictation.state.message })
    last = kind
    ms = stopwatch()
  })
}
