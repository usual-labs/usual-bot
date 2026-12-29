/**
 * The call under way, if there is one. It isn't a chat's: it goes on while you look at another chat
 * or lock the phone, and ends when you hang up, when its chat fails, or after 5 minutes without a word.
 */
import { AppState } from 'react-native'
import type { GatewayModel } from '@/model/gateway/GatewayModel'
import { profileOf } from '@/model/contact'
import { Observable } from '@/model/observable'
import { CallSession } from '@/model/voice/callSession'
import { callThreadFor } from '@/model/voice/callThread'
import { DemoCall } from '@/model/voice/demoCall'
import { GatewayCall } from '@/model/voice/gatewayCall'
import { MicrophoneProblem } from '@/model/voice/microphone'
import { BrowserVoice, readAloudModel } from '@/model/voice/readAloud'
import { voiceServices } from '@/model/voice/services'
import { claimSound } from '@/model/voice/sounds'
import { stopwatch, watch } from '@/model/watch/watch'
import { openPhoneMicrophone, phonePlayer } from '../phone/microphone'
import { openPhoneSocket } from '../phone/openSocket'
import { tailscale } from '../phone/tailnet'
import { OnDeviceCall } from './onDeviceCall'
import { PageCall } from './pageCall'

export interface Call {
  session: CallSession
  gatewayId: string
  chat: string
  bot: string
}

export class Calls extends Observable {
  current: Call | null = null
  /** GPT-Live's web pages, each until its voice has been told goodbye. */
  pages: PageCall[] = []
  private stops: Array<() => void> = []

  constructor(private readonly make: (gateway: GatewayModel, chat: string, live: (page: PageCall) => PageCall) => CallSession = sessionFor) {
    super()
  }

  isWith(gatewayId: string, chat: string) {
    return this.current?.chat === chat && this.current.gatewayId === gatewayId
  }

  start(gateway: GatewayModel, chat: string) {
    const contact = gateway.contact(chat)
    if (!contact || contact.kind === 'room' || this.isWith(gateway.id, chat)) return
    this.hangUp()
    const session = this.make(gateway, chat, (page) => this.keep(page))
    this.current = { session, gatewayId: gateway.id, chat, bot: contact.name }
    const thread = gateway.existingThread(chat)
    this.stops = [
      watchCall(session),
      // It ended itself: nobody spoke for five minutes.
      session.subscribe(() => session.isOver && this.clear(session)),
      thread?.subscribe(() => thread.phase === 'failed' && this.hangUp()) ?? (() => {})
    ]
    this.changed()
    void session.begin()
  }

  hangUp() {
    const session = this.current?.session
    if (!session) return
    session.finish()
    this.clear(session)
  }

  private clear(session: CallSession) {
    if (this.current?.session !== session) return
    this.current = null
    for (const stop of this.stops) stop()
    this.stops = []
    this.changed()
  }

  private keep(page: PageCall): PageCall {
    this.pages = [...this.pages, page]
    const stop = page.subscribe(() => {
      if (page.needsPage || (page.phase.kind !== 'ended' && page.phase.kind !== 'failed')) return
      stop()
      this.pages = this.pages.filter((kept) => kept !== page)
      this.changed()
    })
    return page
  }
}

export const calls = new Calls()
// A call goes on with the phone locked, and so must the way to the gateway.
tailscale.staysOn = () => calls.current !== null
calls.subscribe(() => calls.current === null && tailscale.rest())

function sessionFor(gateway: GatewayModel, chat: string, live: (page: PageCall) => PageCall): CallSession {
  const contact = gateway.contact(chat)!
  const profile = profileOf(contact)
  const thread = callThreadFor(gateway.existingThread(chat) ?? gateway.thread(contact))
  const services = voiceServices(gateway, openPhoneSocket)
  return new CallSession({
    thread,
    hasOwn: true,
    fixed: gateway.isDemo ? new DemoCall(BrowserVoice.isAvailable ? new BrowserVoice() : null) : undefined,
    unavailable: () => (gateway.onlineLink ? null : 'Usual Bot isn’t connected to the gateway, so the call can’t start. Try again once it’s back.'),
    liveStatus: () => services.live.status(profile),
    engine: (choice) => {
      if (choice === 'onDevice') return new OnDeviceCall(thread)
      if (choice === 'gptLive') return live(new PageCall(thread, profile, services.live))
      return new GatewayCall({
        thread,
        profile,
        transcriber: services.transcriber,
        speaker: services.speaker,
        openMicrophone: (options) => openPhoneMicrophone(options).catch((error: unknown) => Promise.reject(error instanceof Error ? new MicrophoneProblem(error.message) : error)),
        makePlayer: () => phonePlayer
      })
    },
    began: () => {
      readAloudModel.callStarted()
      claimSound('call')
    },
    ended: () => readAloudModel.callEnded()
  })
}

/** Writes down each change of the call and how long it took. */
function watchCall(session: CallSession): () => void {
  const all = stopwatch()
  let phase: string | null = null
  let since = stopwatch()
  let lines = 0
  let turns = 0
  const stop = session.subscribe(() => {
    const { call, engine } = session
    if (!call) return
    if (call.transcript.length > lines && call.transcript.at(-1)?.fromYou) turns++
    lines = call.transcript.length
    if (call.phase.kind === phase) return
    watch('call.phase', { engine, now: call.phase.kind, before: phase, ms: since(), at_s: Math.round(all() / 1000), away: AppState.currentState !== 'active' })
    if (call.phase.kind === 'failed') watch('problem.call', { engine, words: call.phase.message, at_s: Math.round(all() / 1000) })
    phase = call.phase.kind
    since = stopwatch()
  })
  return () => {
    stop()
    watch('call.end', { engine: session.engine, s: Math.round(all() / 1000), turns })
  }
}
