/**
 * The message box's dictation: the words go into the box as you speak, after what's there, and typing stops
 * it rather than be written over. ⌘D in the Mac app (⌃⌘M in a browser, which keeps ⌘D) starts and
 * stops it: press it, or hold it while you talk and let go to stop.
 */
import { setMacBusy } from '@/lib/macBusy'
import { useEffect, useMemo, useRef } from 'react'
import { announce } from '@/components/announce'
import { useShortcut } from '@/features/shell/useShortcuts'
import { profileOf } from '@/model/contact'
import { useModel } from '@/model/observable'
import { useGateway } from '@/model/react'
import { Dictation } from '@/model/voice/dictation'
import { dictationEars } from '@/model/voice/macSpeech'
import { voiceServices } from '@/model/voice/services'

/** Held longer than this, letting go of the key stops; a shorter press leaves dictation listening. */
const holdMs = 400

export function useDictation(options: {
  gatewayId: string
  /** The Bot whose speech-to-text hears you; `null` is the gateway's own, in a room. */
  contactId: string | null
  /** The box's text, and what writes it. */
  text: string
  onText: (text: string) => void
  /** Off while a call or a voice note has the microphone. */
  enabled: boolean
}): { dictation: Dictation; start: () => void } {
  const { gatewayId, contactId, text, onText, enabled } = options
  const gateway = useGateway(gatewayId)
  const dictation = useModel(useMemo(() => new Dictation(() => (gateway ? voiceServices(gateway).transcriber : null), undefined, dictationEars), [gateway]))
  const box = useRef({ text, onText })
  box.current.text = text
  box.current.onText = onText
  const pressedAt = useRef<number | null>(null)

  // Leaving the box: words still to come land where they were going.
  useEffect(() => () => dictation.leave(), [dictation])
  useEffect(() => dictation.boxChanged(text), [dictation, text])
  const { announcement } = dictation
  useEffect(() => {
    if (announcement) announce(announcement)
  }, [announcement])
  const kind = dictation.state.kind
  const isActive = dictation.isActive
  useEffect(() => {
    setMacBusy(dictation, isActive)
    return () => setMacBusy(dictation, false)
  }, [dictation, isActive])
  const sending = dictation.sending !== null
  useEffect(() => {
    if (sending) announce('Sending')
    else if (kind === 'listening') announce('Listening')
    else if (kind === 'transcribing') announce('Transcribing')
  }, [kind, sending])

  const start = () => {
    if (!enabled || !gateway) return
    const contact = contactId ? gateway.contact(contactId) : null
    dictation.start(
      box.current.text,
      contact && contact.kind !== 'room' ? profileOf(contact) : null,
      () => box.current.text,
      (next) => {
        box.current.text = next
        box.current.onText(next)
      }
    )
  }

  useShortcut(
    'dictate',
    (event) => {
      if (event.repeat) return
      if (dictation.isListening) {
        pressedAt.current = null
        return dictation.stop()
      }
      if (dictation.isActive) return
      pressedAt.current = performance.now()
      start()
      const up = (release: KeyboardEvent) => {
        if (release.code !== event.code) return
        window.removeEventListener('keyup', up)
        const at = pressedAt.current
        pressedAt.current = null
        if (at !== null && performance.now() - at >= holdMs && dictation.isListening) dictation.stop()
      }
      window.addEventListener('keyup', up)
    },
    enabled && !!gateway
  )
  return { dictation, start }
}
