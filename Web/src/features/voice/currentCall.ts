/**
 * The window's one voice call: who it's with, and its `CallSession`.
 *
 * Kept here rather than in the tray, which React may take away and put back. It ends once, however
 * that comes: End, ⇧⌘H, another chat, five silent minutes, its chat failing or the page going.
 */
import { setMacBusy } from '@/lib/macBusy'
import type { Contact } from '@/model/contact'
import { profileOf } from '@/model/contact'
import type { GatewayModel } from '@/model/gateway/GatewayModel'
import { Observable } from '@/model/observable'
import { CallSession } from '@/model/voice/callSession'
import { callThreadFor } from '@/model/voice/callThread'
import { DemoCall } from '@/model/voice/demoCall'
import { GatewayCall } from '@/model/voice/gatewayCall'
import { LiveCall } from '@/model/voice/liveCall'
import { microphoneUnavailable } from '@/model/voice/microphone'
import { macSpeech } from '@/model/voice/macSpeech'
import { OnDeviceCall } from '@/model/voice/onDeviceCall'
import { deviceVoice, readAloudModel } from '@/model/voice/readAloud'
import { voiceServices } from '@/model/voice/services'
import { claimSound } from '@/model/voice/sounds'

export class CurrentCall extends Observable {
  session: CallSession | null = null
  /** The Bot the call is with. */
  contactId: string | null = null
  gatewayId: string | null = null
  private stops: Array<() => void> = []

  constructor(private readonly make: (gateway: GatewayModel, contact: Contact) => CallSession = sessionFor) {
    super()
  }

  start(gateway: GatewayModel, contactId: string) {
    const contact = gateway.contact(contactId)
    if (!contact || contact.kind === 'room') return
    if (this.contactId === contactId && this.gatewayId === gateway.id) return
    this.end()
    const session = this.make(gateway, contact)
    this.session = session
    this.contactId = contactId
    this.gatewayId = gateway.id
    setMacBusy(this, true)
    const thread = gateway.existingThread(contactId)
    this.stops = [
      // The call ended itself: nobody spoke for five minutes.
      session.subscribe(() => session.isOver && this.clear(session)),
      // A chat that fails mid-call takes the box with it. Left on, the chat coming back would take the microphone unasked.
      thread?.subscribe(() => thread.phase === 'failed' && this.end()) ?? (() => {})
    ]
    this.changed()
    void session.begin()
  }

  end() {
    const session = this.session
    if (!session) return
    session.finish()
    this.clear(session)
  }

  /** The chat on screen now: a call with another one ends. */
  stayWith(gatewayId: string, contactId: string | null) {
    if (this.session && (this.gatewayId !== gatewayId || this.contactId !== contactId)) this.end()
  }

  private clear(session: CallSession) {
    if (this.session !== session) return
    for (const stop of this.stops) stop()
    this.stops = []
    this.session = null
    this.contactId = null
    this.gatewayId = null
    setMacBusy(this, false)
    this.changed()
  }
}

/** A call on the engine Settings or the Bot's gateway chose. The demo's is scripted. */
function sessionFor(gateway: GatewayModel, contact: Contact): CallSession {
  const profile = profileOf(contact)
  const thread = callThreadFor(gateway.existingThread(contact.id) ?? gateway.thread(contact.id))
  const services = voiceServices(gateway)
  return new CallSession({
    thread,
    fixed: gateway.isDemo ? new DemoCall(deviceVoice()) : undefined,
    unavailable: () => microphoneUnavailable() ?? (gateway.onlineLink ? null : 'Usual Bot isn’t connected to the gateway, so the call can’t start. Try again once it’s back.'),
    liveStatus: () => services.live.status(profile),
    hasOwn: macSpeech !== null,
    engine: (choice) => {
      if (choice === 'onDevice' && macSpeech) return new OnDeviceCall({ thread, speech: macSpeech })
      return choice === 'gptLive' ? new LiveCall(thread, profile, services.live) : new GatewayCall({ thread, profile, transcriber: services.transcriber, speaker: services.speaker })
    },
    // The call has the microphone: nothing is read aloud or played until it ends.
    began: () => {
      readAloudModel.callStarted()
      claimSound('call')
    },
    ended: () => readAloudModel.callEnded()
  })
}

export const currentCall = new CurrentCall()

// A call doesn't go on once the page goes.
if (typeof window !== 'undefined') window.addEventListener('pagehide', () => currentCall.end())
