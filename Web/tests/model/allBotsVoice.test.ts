/** Port of HermesKitTests/AllBotsVoiceTests.swift: one voice and one speech-to-text for every Bot. */
import { describe, expect, it } from 'vitest'
import type { AppInfo } from '@shared/api'
import { createDemoApp } from '@/demo'
import { GatewayHTTPFailure, type GatewayHTTP } from '@/gateway/http'
import { AllBotsVoice, allBotsVoice, type VoiceBot } from '@/model/voice/allBotsVoice'
import { displayVoice, namedBots, voicesOf } from '@/model/voice/voiceConfig'

const bot = (profile: string, name = profile): VoiceBot => ({ profile, name })
const edge = (voice: string) => ({ tts: { provider: 'edge', edge: { voice } } })
const [aria, jenny, sonia] = ['en-US-AriaNeural', 'en-US-JennyNeural', 'en-GB-SoniaNeural']
const twelve = Array.from({ length: 12 }, (_, index) => bot(`bot-${index + 1}`, `Bot ${index + 1}`))

/** A gateway answering from `files`; `refuse` throws for a profile's write. */
function setup(bots: VoiceBot[], files: Record<string, unknown>, main = 'default', refuse: (profile: string) => Promise<void> | void = () => undefined) {
  const requests: Array<{ method: string; profile: string; body?: unknown }> = []
  const http = (async (path: string, init: { method?: string; body?: unknown } = {}) => {
    const profile = new URL(path, 'http://hermes.example.com').searchParams.get('profile')!
    requests.push({ method: init.method ?? 'GET', profile, body: init.body })
    if (init.method === 'PUT') await refuse(profile)
    else if (files[profile] instanceof Error) throw files[profile]
    return files[profile] ?? {}
  }) as GatewayHTTP
  const voice = new AllBotsVoice({ http: () => http, isOnline: () => true })
  voice.setBots(bots, main)
  return { voice, requests, puts: () => requests.filter(({ method }) => method === 'PUT') }
}

describe('AllBotsVoice', () => {
  it('reads an absent voice as Hermes’s default', async () => {
    const { voice } = setup([bot('default'), bot('ops')], { ops: edge(aria) })
    await voice.refresh()
    expect(voice.spoken).toEqual({ provider: 'edge', voice: aria })
    expect(voice.voiceDiffers).toEqual([])
    expect(voice.dictation).toBeNull()
    expect(voice.offersAutomaticDictation).toBe(true)
  })

  it('shows most Bots’ voice and names the others; a tie is the main Bot’s', async () => {
    const split = setup(twelve, Object.fromEntries(twelve.map(({ profile }, index) => [profile, edge(index < 3 ? sonia : aria)])), 'bot-12')
    await split.voice.refresh()
    expect(split.voice.spoken?.voice).toBe(aria)
    expect(namedBots(split.voice.voiceDiffers)).toBe('Bot 1, Bot 2 and Bot 3')
    const tie = setup([bot('atlas'), bot('ledger'), bot('default'), bot('ops')], { atlas: edge(sonia), ledger: edge(sonia) })
    await tie.voice.refresh()
    expect(tie.voice.spoken?.voice).toBe(aria)
    expect(tie.voice.voiceDiffers.map(({ name }) => name)).toEqual(['atlas', 'ledger'])
  })

  it('counts a Bot it couldn’t read as unknown, not different', async () => {
    const { voice } = setup([bot('default'), bot('ledger')], { ledger: new Error('no') })
    await voice.refresh()
    expect(voice.voiceDiffers).toEqual([])
    expect(voice.unread).toEqual([bot('ledger')])
    expect(voice.offersAutomaticDictation).toBe(false)
  })

  it('writes a voice only to Bots that differ, one at a time, and nothing else', async () => {
    let [open, most] = [0, 0]
    const { voice, puts } = setup(twelve, { 'bot-2': edge(jenny), 'bot-3': edge(jenny) }, 'bot-12', async () => {
      most = Math.max(most, ++open)
      await Promise.resolve()
      open--
    })
    await voice.refresh()
    await voice.setVoice(jenny)
    expect(puts()).toHaveLength(10)
    expect(most).toBe(1)
    expect(puts()[0]!.body).toEqual({ config: { tts: { provider: 'edge', edge: { voice: jenny } } }, profile: 'bot-1' })
    expect(voice.spoken?.voice).toBe(jenny)
    expect(voice.voiceDiffers).toEqual([])
  })

  it('writes ElevenLabs’ voice under its own key', async () => {
    const eleven = (voice: string) => ({ tts: { provider: 'elevenlabs', elevenlabs: { voice_id: voice } } })
    const { voice, puts } = setup([bot('default'), bot('ops')], { default: eleven('a'), ops: eleven('b') })
    await voice.refresh()
    await voice.useVoiceForAll()
    expect(puts()).toEqual([{ method: 'PUT', profile: 'ops', body: { config: eleven('a'), profile: 'ops' } }])
  })

  it('sets speech-to-text for every Bot, after which Automatic isn’t offered', async () => {
    const { voice, puts } = setup([bot('default'), bot('ops')], {})
    await voice.refresh()
    await voice.setDictation('groq')
    expect(puts().map(({ body }) => (body as { config: unknown }).config)).toEqual([{ stt: { provider: 'groq' } }, { stt: { provider: 'groq' } }])
    expect(voice.dictation).toBe('groq')
    expect(voice.offersAutomaticDictation).toBe(false)
  })

  it('says which Bot refused, and tries only that one again', async () => {
    let managed = true
    const { voice, puts } = setup(twelve, {}, 'bot-12', (profile) => {
      if (managed && profile === 'bot-1') throw new GatewayHTTPFailure(409, 'Managed config', {})
    })
    await voice.refresh()
    await voice.setVoice(jenny)
    expect(voice.lastWrite?.summary).toBe('Set for 11 of 12 Bots.')
    expect(voice.lastWrite?.failures.map(({ line }) => line)).toEqual(['Bot 1 didn’t change: its settings are managed on the gateway.'])
    managed = false
    const before = puts().length
    await voice.tryAgain()
    expect(puts().slice(before).map(({ profile }) => profile)).toEqual(['bot-1'])
    expect(voice.lastWrite).toBeNull()
  })

  it('asks nothing while offline, and says so', async () => {
    let asked = 0
    const voice = new AllBotsVoice({ http: () => (async () => asked++) as unknown as GatewayHTTP, isOnline: () => false })
    voice.setBots([bot('default')], 'default')
    await voice.refresh()
    await voice.setVoice(jenny)
    expect(asked).toBe(0)
    expect(voice.unavailableReason).toBe('Offline. Change voices when the gateway is back.')
  })

  it('gives a new Bot the shared voice, and only reads one that appears', async () => {
    const files: Record<string, unknown> = { default: edge(jenny) }
    const { voice, puts } = setup([bot('default')], files)
    await voice.refresh()
    await voice.applyShared(bot('scout'))
    expect(puts()).toMatchObject([{ profile: 'scout', body: { config: { tts: { edge: { voice: jenny } } } } }])
    files.nova = edge(sonia)
    voice.setBots([bot('default'), bot('nova')], 'default')
    await voice.refresh()
    expect(puts()).toHaveLength(1)
    expect(voice.voiceDiffers).toEqual([bot('nova')])
  })

  it('leaves the shared voice alone when the list is read during a write', async () => {
    let release: () => void = () => undefined
    const files: Record<string, unknown> = {}
    const { voice } = setup(twelve, files, 'bot-12', async (profile) => {
      files[profile] = edge(jenny)
      await new Promise<void>((resolve) => (release = resolve))
    })
    await voice.refresh()
    const write = voice.setVoice(jenny)
    await voice.refresh()
    expect(voice.writing).toEqual({ current: 1, total: 12 })
    expect(voice.spoken?.voice).toBe(aria)
    let done = false
    void write.then(() => (done = true))
    while (!done) {
      release()
      await new Promise((resolve) => setTimeout(resolve, 0))
    }
    expect(voice.spoken?.voice).toBe(jenny)
    expect(voice.voiceDiffers).toEqual([])
  })

  it('writes hidden Bots too, in the demo', async () => {
    const info: AppInfo = { build: { version: '1.0', build: 0, commit: 'test' }, demo: true, gateways: [], allowedGateways: [] }
    const app = createDemoApp(info, new URLSearchParams())
    app.start()
    const voice = allBotsVoice(app.active!)
    await voice.refresh()
    expect(namedBots(voice.voiceDiffers)).toBe('Atlas and Ops')
    await voice.setVoice(jenny)
    expect(voice.voiceDiffers).toEqual([])
    for (const hidden of app.active!.hiddenBots) expect(voice.demoConfigs[hidden.details?.profile ?? hidden.id]?.voices.edge).toBe(jenny)
  })
})

it('names voices and lists what a provider has, with what the Bots use', () => {
  expect([aria, 'pNInz6obpgDQGcFmaJgB', '', 'nova'].map(displayVoice)).toEqual(['Aria', 'Adam', 'Default', 'nova'])
  expect(voicesOf('edge', ['en-AU-NatashaNeural', aria])).toHaveLength(6)
  expect(voicesOf('piper', [])).toEqual(['en_US-lessac-medium'])
  expect(namedBots(twelve)).toBe('Bot 1, Bot 2 and Bot 3 and 9 more')
})
