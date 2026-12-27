/**
 * The call under way, if there is one. It isn't a screen's: it goes on while you look at another chat
 * or lock the phone, and ends when you hang up, when it can't go on, or after 5 minutes without a word.
 */
import { AppState } from 'react-native'
import type { GatewayModel } from '@/model/gateway/GatewayModel'
import { profileOf } from '@/model/contact'
import { Observable } from '@/model/observable'
import { callThreadFor, type CallEngine } from '@/model/voice/callThread'
import { DemoCall } from '@/model/voice/demoCall'
import { GatewayCall } from '@/model/voice/gatewayCall'
import { MicrophoneProblem } from '@/model/voice/microphone'
import { voiceServices } from '@/model/voice/services'
import { stopwatch, watch } from '@/model/watch/watch'
import { deviceLanguage } from '../phone/device'
import { openPhoneMicrophone, phonePlayer } from '../phone/microphone'
import { openPhoneSocket } from '../phone/openSocket'
import { tailscale } from '../phone/tailnet'
import { OnDeviceCall } from './onDeviceCall'
import { liveSession, PageCall } from './pageCall'

export type EngineName = 'device' | 'gateway' | 'live'
export const engines: Array<{ name: EngineName; title: string; about: string }> = [
  { name: 'device', title: 'On-device', about: 'Your voice stays on this iPhone. The Bot answers in one of its voices.' },
  { name: 'gateway', title: 'Gateway', about: 'The Bot’s own speech settings on Hermes. Your voice goes there, and it may cost money.' },
  { name: 'live', title: 'GPT-Live', about: 'OpenAI’s voice talks with you and hands work to the Bot. It bills by the minute.' }
]

const quietMs = 5 * 60_000

export interface Call {
  engine: CallEngine
  name: EngineName
  gatewayId: string
  chat: string
  bot: string
  started: number
}

class Calls extends Observable {
  current: Call | null = null
  private stop: (() => void) | null = null

  start(gateway: GatewayModel, chat: string, name: EngineName) {
    this.hangUp()
    const contact = gateway.contact(chat)
    if (!contact) return
    const engine = makeEngine(gateway, chat, name)
    this.current = { engine, name, gatewayId: gateway.id, chat, bot: contact.name, started: Date.now() }
    this.stop = watchCall(engine, name, () => this.hangUp())
    this.changed()
    void engine.start()
  }

  hangUp() {
    const call = this.current
    if (!call) return
    this.current = null
    call.engine.end()
    this.stop?.()
    this.stop = null
    this.changed()
  }
}

export const calls = new Calls()
// A call goes on with the phone locked, and so must the way to the gateway.
tailscale.staysOn = () => calls.current !== null

function makeEngine(gateway: GatewayModel, chat: string, name: EngineName): CallEngine {
  if (gateway.isDemo) return new DemoCall(null)
  const contact = gateway.contact(chat)!
  const profile = profileOf(contact)
  const thread = callThreadFor(gateway.thread(contact))
  const services = voiceServices(gateway, openPhoneSocket)
  if (name === 'device') return new OnDeviceCall(thread, deviceLanguage())
  if (name === 'gateway') {
    return new GatewayCall({
      thread,
      profile,
      transcriber: services.transcriber,
      speaker: services.speaker,
      openMicrophone: (options) => openPhoneMicrophone(options).catch((error: unknown) => Promise.reject(error instanceof Error ? new MicrophoneProblem(error.message) : error)),
      makePlayer: () => phonePlayer
    })
  }
  const address = (path: string) => `/api/audio/voice-live/${path}?profile=${encodeURIComponent(profile ?? '')}`
  return new PageCall(thread, {
    open: async (sdp, history) => liveSession(await gateway.http!(address('session'), { method: 'POST', body: { sdp, history } })),
    release: async (id) => void (await gateway.http!(address('release'), { method: 'POST', body: { release_id: id } }))
  })
}

/** Writes down each change of the call and how long it took, and ends one nobody talks in. */
function watchCall(engine: CallEngine, name: EngineName, hangUp: () => void): () => void {
  const all = stopwatch()
  let phase = ''
  let since = stopwatch()
  let lines = engine.transcript.length
  let lastWord = Date.now()
  let turns = 0
  watch('call.start', { engine: name })
  const look = () => {
    if (engine.transcript.length !== lines || engine.heard !== '' || engine.phase.kind === 'speaking') lastWord = Date.now()
    if (engine.transcript.length > lines && engine.transcript.at(-1)?.fromYou) turns++
    lines = engine.transcript.length
    if (engine.phase.kind === phase) return
    watch('call.phase', { engine: name, now: engine.phase.kind, before: phase || null, ms: since(), at_s: Math.round(all() / 1000), away: AppState.currentState !== 'active' })
    if (engine.phase.kind === 'failed') watch('problem.call', { engine: name, words: engine.phase.message, at_s: Math.round(all() / 1000) })
    phase = engine.phase.kind
    since = stopwatch()
  }
  const stop = engine.subscribe(look)
  look()
  const quiet = setInterval(() => {
    if (Date.now() - lastWord < quietMs || phase === 'failed') return
    watch('call.quiet', { ms: Date.now() - lastWord })
    hangUp()
  }, 5_000)
  return () => {
    stop()
    clearInterval(quiet)
    watch('call.end', { engine: name, s: Math.round(all() / 1000), turns })
  }
}
