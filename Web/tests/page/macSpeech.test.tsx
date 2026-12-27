// @vitest-environment jsdom
/** Dictation and calls "On this Mac" in Usual Bot Desktop, as UsualUITests' VoiceSettingsTests and CallSettingsPanelTests have the Mac's. */
import './browser'
import { desk } from './desktopBridge'
import { mac } from './desktopSpeech'
import { act } from 'react'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { nameOf, openPage, type Page } from './openPage'
import { currentCall } from '@/features/voice/currentCall'
import { voicePreferences } from '@/model/voice/callSettings'
import { Dictation } from '@/model/voice/dictation'
import { dictationEars, macSpeech } from '@/model/voice/macSpeech'
import { Microphone } from '@/model/voice/microphone'
import { PushToTalk } from '@/model/voice/pushToTalk'

const realOpen = Microphone.open.bind(Microphone)
const microphone = { onPCM: null as ((pcm: Uint8Array) => void) | null, onLevel: null, seconds: 0, keepListening: () => true, stop: async () => null, close: () => undefined }

beforeEach(() => {
  desk.did.length = 0
  mac.permission = 'allowed'
  Microphone.open = async () => microphone as never
})
afterEach(() => void (Microphone.open = realOpen))

const pickers = () => [...document.querySelectorAll<HTMLElement>('[role=combobox]')]
const labelOf = (picker: Element) => document.getElementById(picker.getAttribute('aria-labelledby') ?? '')?.textContent ?? ''
const picker = (label: string) => {
  const found = pickers().find((candidate) => labelOf(candidate) === label)
  if (!found) throw new Error(`No ${label}: ${pickers().map(labelOf).join(' | ')}`)
  return found
}
const options = () => [...document.querySelectorAll('[role=option]')]

/** Opens a picker's menu and gives its choices. */
async function open(page: Page, label: string): Promise<string[]> {
  await page.key(picker(label), 'ArrowDown')
  return options().map(nameOf)
}
async function choose(page: Page, label: string, choice: string) {
  await open(page, label)
  const option = options().find((option) => nameOf(option) === choice)
  if (!option) throw new Error(`No ${choice}: ${options().map(nameOf).join(' | ')}`)
  await act(async () => (option as HTMLElement).focus())
  await page.key(option, 'Enter')
  await page.settle()
}

describe('Settings › Voice', () => {
  it('has this Mac hear dictation first, then the gateway’s ways', async () => {
    const page = await openPage('/settings/voice')
    await page.settle()
    expect(picker('Dictation').textContent).toBe('On this Mac')
    expect(page.text()).toContain('Every Bot speaks and hears with these.')
    expect(page.text()).not.toContain('which may cost money')
    const choices = await open(page, 'Dictation')
    expect(choices[0]).toBe('On this Mac')
    expect(choices.slice(1).every((choice) => choice.startsWith('Gateway, '))).toBe(true)
    await page.key(options()[0]!, 'Escape')
    await choose(page, 'Dictation', choices.find((choice) => choice !== 'Gateway, Automatic' && choice.startsWith('Gateway'))!)
    expect(voicePreferences.dictation).toBe('gateway')
    expect(dictationEars()).toBeNull()
    expect(page.text()).toContain('Your voice goes to your gateway’s speech-to-text, which may cost money.')
    await choose(page, 'Dictation', 'On this Mac')
    expect(dictationEars()).toBe(macSpeech)
  })

  it('has the call’s language with its engine, and the Mac’s voices for it', async () => {
    const page = await openPage('/settings/voice')
    await page.settle()
    expect(page.text()).toContain('Automatic uses GPT-Live when your gateway has it, otherwise On-device.')
    expect(await open(page, 'Call engine')).toEqual(['Automatic', 'On-device', 'Gateway', 'GPT-Live'])
    await page.key(options()[0]!, 'Escape')
    expect(await open(page, 'Device voice')).toEqual(['Best available', 'Zoe', 'Daniel'])
    await page.key(options()[0]!, 'Escape')
    await choose(page, 'Device voice', 'Daniel')
    expect(voicePreferences.voice).toBe('daniel')
    expect(await open(page, 'Language')).toEqual(['Follow System', 'English (United Kingdom)', 'Swedish (Sweden)'])
    await page.key(options()[0]!, 'Escape')
    await choose(page, 'Language', 'Swedish (Sweden)')
    // A voice is for one language.
    expect([voicePreferences.language, voicePreferences.voice]).toEqual(['sv-SE', ''])
    expect(await open(page, 'Device voice')).toEqual(['Best available', 'Alva'])
  })
})

describe('a call in the app', () => {
  it('has voice, speed, language and engine, in that order', async () => {
    const page = await openPage('/g/{gateway}/c/scribe')
    await page.settle()
    await act(async () => currentCall.start(page.app.active!, 'scribe'))
    await page.press('Call settings')
    await page.settle()
    expect(pickers().map(labelOf)).toEqual(['Voice', 'Language', 'Engine'])
    expect(await open(page, 'Language')).toEqual(['Automatic', 'English (United Kingdom)', 'Swedish (Sweden)'])
  })
})

describe('the message box', () => {
  it('writes what this Mac hears, and offers System Settings when it’s off', async () => {
    const page = await openPage('/g/{gateway}/c/scribe')
    await page.settle()
    await page.press('Dictate')
    await page.settle()
    expect(desk.did.find(([what]) => what === 'hear')?.[1]).toEqual({ language: null, onDevice: true })
    await mac.hears({ words: 'check the backups' })
    expect(page.box().value).toBe('check the backups')
    await page.press('Stop dictation')
    await mac.hears({ words: 'Check the backups.', ended: true })
    expect(page.box().value).toBe('Check the backups.')
    expect(page.has('Dictate')).toBe(true)

    mac.permission = 'speechOff'
    await page.press('Dictate')
    await page.settle()
    expect(page.text()).toContain('Speech recognition is off for Usual Bot Desktop.')
    await page.press('Open Settings')
    expect(desk.did.at(-1)).toEqual(['speechSettings', 'speech'])
  })
})

describe('Push to Talk', () => {
  it('asks first, as the Mac’s questions would end the hold', async () => {
    const page = await openPage('/g/{gateway}/c/scribe')
    const ears = macSpeech!
    ears.isUndecided = true
    const talk = new PushToTalk(
      () => page.app.active,
      () => false,
      { recipient: () => '', readsReply: () => false },
      new Dictation(() => null, async () => microphone as never, dictationEars)
    )
    talk.begin()
    expect(talk.phase).toEqual({ kind: 'problem', message: 'Allow the microphone, then hold the key again.' })
    await page.settle()
    expect(ears.isUndecided).toBe(false)
    talk.begin()
    await page.settle()
    expect(talk.phase.kind).toBe('listening')
    await mac.hears({ words: 'Ship it' })
    talk.release()
    expect(talk.phase.kind).toBe('sending')
    // The last words, once the key is up, go too.
    await mac.hears({ words: 'Ship it today', ended: true })
    await page.settle(80)
    expect(talk.words).toBe('Ship it today')
    talk.cancel()
  })
})
