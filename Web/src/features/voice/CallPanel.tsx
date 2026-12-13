/**
 * Port of UsualUI/Call/CallView.swift's `CallBar`.
 *
 * The call, as a bar over the top of the chat (the conversation keeps scrolling behind it): the
 * Bot, its voice as dots, settings, transcript, mute and end. Settings and the transcript open as
 * a panel inside the bar. The engine is GPT-Live (`LiveCall`) or the Bot's own speech on the
 * gateway (`GatewayCall`), as the settings or the Bot's gateway choose; the web has no on-device
 * engine. Nothing falls back on its own: you chose where your voice goes.
 */
import { Ellipsis, Mic, MicOff, PhoneOff, RotateCw, Settings2 } from 'lucide-react'
import { useCallback, useEffect, useRef, useState } from 'react'
import { announce } from '@/components/announce'
import { AgentAvatar } from '@/components/avatar/AgentAvatar'
import { agentTint } from '@/components/avatar/avatarStyle'
import { Button } from '@/components/ui/button'
import { withShortcut } from '@/features/shell/keyboard'
import { useShortcut } from '@/features/shell/useShortcuts'
import { CallButton, CallSettingsPanel, TranscriptPanel, VoiceDots } from '@/features/voice/CallParts'
import { profileOf } from '@/model/contact'
import type { GatewayModel } from '@/model/gateway/GatewayModel'
import { useModel } from '@/model/observable'
import { useGateway } from '@/model/react'
import { resolveCallEngine, voicePreferences } from '@/model/voice/callSettings'
import { callThreadFor, type CallEngine } from '@/model/voice/callThread'
import { DemoCall } from '@/model/voice/demoCall'
import { GatewayCall } from '@/model/voice/gatewayCall'
import { LiveCall } from '@/model/voice/liveCall'
import { microphoneUnavailable } from '@/model/voice/microphone'
import { BrowserVoice, readAloudModel } from '@/model/voice/readAloud'
import { voiceServices } from '@/model/voice/services'
import { claimSound } from '@/model/voice/sounds'
import type { VoiceLiveStatus } from '@/model/voice/voiceLive'

type Panel = 'settings' | 'transcript'
type EngineName = 'gateway' | 'gptLive' | 'demo'

export function CallPanel(props: { gatewayId: string; contactId: string; onEnd: () => void }) {
  const { gatewayId, contactId, onEnd } = props
  const gateway = useGateway(gatewayId)
  const contact = gateway?.contact(contactId) ?? null
  const [call, setCall] = useState<CallEngine | null>(null)
  const [engine, setEngine] = useState<EngineName | null>(null)
  /** Set when the call can't run, e.g. GPT-Live without an OpenAI key on the gateway, or no microphone. */
  const [engineProblem, setEngineProblem] = useState<string | null>(null)
  const [liveStatus, setLiveStatus] = useState<VoiceLiveStatus | null>(null)
  const [panel, setPanel] = useState<Panel | null>(null)
  const [attempt, setAttempt] = useState(0)
  useModel(call)
  const ended = useRef(false)
  const onEndRef = useRef(onEnd)
  onEndRef.current = onEnd

  // Picks the engine and starts the call; again when the engine setting changes or you try again.
  useEffect(() => {
    if (!gateway || !contact) return
    let cancelled = false
    let made: CallEngine | null = null
    setEngineProblem(null)
    void begin(gateway, profileOf(contact), contactId).then((result) => {
      if (cancelled) return result.call?.end()
      made = result.call
      setCall(result.call)
      setEngine(result.engine)
      setLiveStatus(result.liveStatus)
      if (result.problem) {
        setEngineProblem(result.problem)
        if (result.openSettings) setPanel('settings')
      }
      void result.call?.start()
    })
    return () => {
      cancelled = true
      made?.end()
    }
    // The contact object changes with every roster read; the call is for the Bot, not the read.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [gateway, contactId, attempt])

  // The call has the microphone: nothing is read aloud or played until it ends.
  useEffect(() => {
    readAloudModel.callStarted()
    claimSound('call')
    return () => readAloudModel.callEnded()
  }, [])

  const hangUp = useCallback(() => {
    if (ended.current) return
    ended.current = true
    call?.end()
    onEndRef.current()
  }, [call])

  // A call doesn't go on once the page goes.
  useEffect(() => {
    window.addEventListener('pagehide', hangUp)
    return () => window.removeEventListener('pagehide', hangUp)
  }, [hangUp])

  useShortcut('endCall', () => hangUp())

  const phase = call?.phase ?? { kind: 'starting' as const }
  const name = contact?.name ?? 'The Bot'
  const status = (() => {
    switch (phase.kind) {
      case 'starting':
        return 'Connecting'
      case 'listening':
        return call?.muted ? 'Muted' : 'Listening'
      case 'thinking':
        return gateway?.existingThread(contactId)?.needsYou ? 'Waiting for your OK in the chat' : 'Thinking'
      case 'speaking':
        return `${name} is speaking`
      case 'ended':
        return 'Call ended'
      case 'failed':
        return phase.message
    }
  })()
  const problem = engineProblem ?? (phase.kind === 'failed' ? phase.message : null)

  useEffect(() => {
    if (problem) announce(problem)
    else if (phase.kind === 'listening' || phase.kind === 'speaking') announce(status)
    // Said when the phase changes, not each time the dots move.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [phase.kind, problem])

  if (!gateway || !contact) return null
  const tint = agentTint(contact.id, contact.tint)
  const toggle = (next: Panel) => setPanel((current) => (current === next ? null : next))

  return (
    <section
      aria-label={`Voice call with ${name}`}
      className="mx-auto w-full max-w-[680px] overflow-hidden rounded-[30px] border border-border bg-floating/90 shadow-float backdrop-blur-xl"
      data-slot="call-panel"
    >
      <div className="flex items-center gap-3 py-2.5 pr-2.5 pl-[18px] max-sm:gap-2 max-sm:pl-3">
        <AgentAvatar contact={{ ...contact, activity: 'idle' }} size={40} showsStatus={false} />
        <div className="min-w-0 flex-1" role="status" aria-label={status}>
          <VoiceDots levels={call?.levels ?? new Array<number>(14).fill(0)} speaking={phase.kind === 'speaking'} tint={tint} />
        </div>
        <CallButton icon={Settings2} label="Call settings" active={panel === 'settings'} onClick={() => toggle('settings')} />
        <CallButton icon={Ellipsis} label="Transcript" active={panel === 'transcript'} onClick={() => toggle('transcript')} />
        <CallButton
          icon={call?.muted ? MicOff : Mic}
          label={call?.muted ? 'Unmute' : 'Mute'}
          active={call?.muted === true}
          onClick={() => {
            if (call) call.muted = !call.muted
          }}
        />
        {/* Not Esc, which also closes menus and cancels a reply: a missed one would hang up. */}
        <CallButton icon={PhoneOff} label="End call" tip={withShortcut('End call', 'endCall')} destructive onClick={hangUp} />
      </div>
      {problem ? (
        <div className="flex flex-col items-center gap-2.5 border-t border-border p-4">
          <p className="text-center text-[13.5px] text-secondary-ink" role="alert">
            {problem}
          </p>
          {!engineProblem?.startsWith('GPT-Live') && (
            <Button type="button" size="sm" variant="secondary" onClick={() => setAttempt((value) => value + 1)}>
              <RotateCw aria-hidden="true" />
              Try Again
            </Button>
          )}
          {panel === 'settings' && <CallSettingsPanel engine={engine} liveStatus={liveStatus} onEngineChange={() => setAttempt((value) => value + 1)} />}
        </div>
      ) : (
        panel && (
          <div className="border-t border-border">
            {panel === 'settings' ? (
              <CallSettingsPanel engine={engine} liveStatus={liveStatus} onEngineChange={() => setAttempt((value) => value + 1)} />
            ) : (
              <TranscriptPanel transcript={call?.transcript ?? []} heard={call?.heard ?? ''} botName={name} />
            )}
          </div>
        )
      )}
    </section>
  )
}

interface Begun {
  call: CallEngine | null
  engine: EngineName | null
  liveStatus: VoiceLiveStatus | null
  problem?: string
  openSettings?: boolean
}

/** Picks the engine (`resolveCallEngine`) and makes the call; `start()` is the caller's. */
async function begin(gateway: GatewayModel, profile: string, contactId: string): Promise<Begun> {
  if (gateway.isDemo) return { call: new DemoCall(BrowserVoice.isAvailable ? new BrowserVoice() : null), engine: 'demo', liveStatus: null }
  const unavailable = microphoneUnavailable()
  if (unavailable) return { call: null, engine: null, liveStatus: null, problem: unavailable }
  if (!gateway.onlineLink) return { call: null, engine: null, liveStatus: null, problem: 'Usual Bot isn’t connected to the gateway, so the call can’t start. Try again once it’s back.' }
  const services = voiceServices(gateway)
  const choice = voicePreferences.engine
  const liveStatus = choice === 'gateway' ? null : await services.live.status(profile).catch(() => null)
  const thread = callThreadFor(gateway.existingThread(contactId) ?? gateway.thread(contactId))
  const resolved = resolveCallEngine(choice, liveStatus)
  switch (resolved.kind) {
    case 'gptLive':
      return { call: new LiveCall(thread, profile, services.live), engine: 'gptLive', liveStatus }
    case 'gateway':
      return { call: new GatewayCall({ thread, profile, transcriber: services.transcriber, speaker: services.speaker }), engine: 'gateway', liveStatus }
    case 'unavailable':
      return { call: null, engine: null, liveStatus, problem: resolved.problem, openSettings: true }
  }
}
