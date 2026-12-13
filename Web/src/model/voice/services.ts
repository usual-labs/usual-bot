/**
 * Port of the voice half of UsualUI's environment (`\.transcriber`, `\.speaker`, `\.voiceLive`,
 * set from the gateway in use): a gateway's speech-to-text, text-to-speech and GPT-Live, made once
 * per gateway model and asked for by dictation, calls and Settings › Voice.
 */
import type { GatewayModel } from '@/model/gateway/GatewayModel'
import { openBrowserSocket, type SocketFactory } from '@/model/screen/socket'
import { GatewaySpeaker } from '@/model/voice/speech'
import { GatewayTranscriber, type VoiceServiceOptions } from '@/model/voice/transcription'
import { VoiceLiveService } from '@/model/voice/voiceLive'

export interface VoiceServices {
  transcriber: GatewayTranscriber
  speaker: GatewaySpeaker
  live: VoiceLiveService
}

const made = new WeakMap<GatewayModel, VoiceServices>()

export function voiceServices(gateway: GatewayModel, makeSocket: SocketFactory = openBrowserSocket): VoiceServices {
  let services = made.get(gateway)
  if (!services) {
    // Only while the link is up: offline, voice says so rather than wait on a request that can't go.
    const options: VoiceServiceOptions = { gatewayId: gateway.id, http: () => (gateway.onlineLink ? gateway.http : null), makeSocket, isDemo: gateway.isDemo }
    services = { transcriber: new GatewayTranscriber(options), speaker: new GatewaySpeaker(options), live: new VoiceLiveService(options.http) }
    made.set(gateway, services)
  }
  return services
}
