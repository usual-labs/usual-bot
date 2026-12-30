// @vitest-environment jsdom
import './browser'
import { desk } from './desktopBridge'
import { beforeEach, describe, expect, it } from 'vitest'
import { pushToTalkChoices } from '@/model/voice/pushToTalkKey'
import { nameOf, openPage, type Page } from './openPage'

const section = (title: string) => {
  const found = [...document.querySelectorAll('section')].find((candidate) => candidate.querySelector('h3')?.textContent === title)
  if (!found) throw new Error(`No section ${title}`)
  return found
}
const sections = () => [...document.querySelectorAll('section h3')].map((title) => title.textContent)

async function general(): Promise<Page> {
  const page = await openPage('/settings/general')
  await page.settle(10)
  return page
}

beforeEach(() => {
  desk.did.length = 0
  desk.quickKey = { label: '⌥Space', isOn: true, problem: null }
  desk.talk = { key: null, status: 'off' }
  pushToTalkChoices.choose(null)
})

describe('Settings › General in Usual Bot', () => {
  it('has the Mac’s own sections, and zoom', async () => {
    await general()
    expect(sections()).toEqual(['Appearance', 'Chat', 'Hidden Bots', 'Quick Message', 'This Mac', 'Updates'])
    expect(section('Appearance').textContent).toContain('⌘+ and ⌘− zoom too. ⌘0 goes back to 100%.')
    expect(section('Appearance').textContent).toContain('100%')
  })

  it('opens at login, and says when macOS wants it approved', async () => {
    const page = await general()
    const toggle = section('This Mac').querySelector<HTMLButtonElement>('[role=switch]')!
    expect(toggle.getAttribute('aria-checked')).toBe('false')
    desk.extras = { ...desk.extras, loginNeedsApproval: true }
    await page.settle()
    window.dispatchEvent(new Event('focus'))
    await page.settle(10)
    expect(toggle.getAttribute('aria-checked')).toBe('true')
    await page.press('Approve in Login Items')
    expect(desk.did).toContainEqual(['showLoginItems', undefined])
    desk.extras = { ...desk.extras, loginNeedsApproval: false }
  })

  it('checks spelling, shows in the menu bar and updates by itself until each is turned off', async () => {
    const page = await general()
    const switchFor = (label: string) => [...document.querySelectorAll('[role=switch]')].find((element) => document.getElementById(element.getAttribute('aria-labelledby') ?? '')?.textContent === label) as HTMLButtonElement
    for (const label of ['Check spelling while typing', 'Show in menu bar']) expect(switchFor(label).getAttribute('aria-checked')).toBe('true')
    // A build that isn't from GitHub Releases has no updates to take.
    expect(switchFor('Update automatically').disabled).toBe(true)
    expect(section('Updates').textContent).toContain('Only the app from GitHub Releases updates.')
    switchFor('Show in menu bar').click()
    await page.settle(10)
    expect(desk.did).toContainEqual(['choose', { menuBar: false }])
    expect(section('This Mac').textContent).toContain('opens again from the Dock')
    switchFor('Check spelling while typing').click()
    await page.settle(10)
    expect(desk.did).toContainEqual(['choose', { spellCheck: false }])
    desk.choices = { spellCheck: true, menuBar: true, autoUpdate: true, betas: false }
  })

  it('offers betas only where the app knows them', async () => {
    await general()
    expect(section('Updates').textContent).toContain('Get beta versions')
  })

  it('leaves betas out in an older app', async () => {
    delete desk.choices.betas
    await general()
    expect(section('Updates').textContent).not.toContain('Get beta versions')
    desk.choices.betas = false
  })

  it('records Quick Message’s key from what you press', async () => {
    const page = await general()
    await page.press('Quick Message keyboard shortcut: ⌥Space')
    expect(desk.did).toContainEqual(['quickKey', { to: 'recording' }])
    expect(section('Quick Message').textContent).toContain('Press shortcut…')
    // Modifiers alone are the start of one; a letter alone can't be one.
    await page.key(window, 'Alt', { code: 'AltLeft', altKey: true })
    await page.key(window, 'b', { code: 'KeyB' })
    expect(section('Quick Message').textContent).toContain('Include Control, Option or Command in the shortcut.')
    await page.key(window, '∫', { code: 'KeyB', altKey: true, ctrlKey: true })
    await page.settle(10)
    expect(desk.did.at(-1)).toEqual(['quickKey', { to: 'combo', accelerator: 'Control+Alt+B', label: '⌃⌥B' }])
    expect(section('Quick Message').textContent).toContain('⌃⌥B')
  })

  it('keeps the key on Esc without closing Settings, and can turn it off', async () => {
    const page = await general()
    await page.press('Quick Message keyboard shortcut: ⌥Space')
    await page.key(window, 'Escape', { code: 'Escape' })
    await page.settle(10)
    expect(desk.did.at(-1)).toEqual(['quickKey', { to: 'keep' }])
    expect(sections()).toContain('Quick Message')
    await page.press('Disable Shortcut')
    await page.settle(10)
    expect(section('Quick Message').textContent).toContain('Shortcut off. Quick Message is still in the menu bar.')
    expect(page.button('Disable Shortcut').disabled).toBe(true)
  })
})

describe('Settings › Privacy', () => {
  it('turns the lock on, and off only through the app', async () => {
    const page = await openPage('/settings/privacy')
    await page.settle(10)
    const toggle = () => [...document.querySelectorAll('[role=switch]')].find((element) => document.getElementById(element.getAttribute('aria-labelledby') ?? '')?.textContent === 'Require Touch ID') as HTMLButtonElement
    expect(document.body.textContent).toContain('App Lock')
    toggle().click()
    expect(desk.did).toContainEqual(['lock', { isOn: true }])
    // The app says it's on.
    await desk.fire('lock', { ...desk.lock, isOn: true, delay: 60 })
    expect(toggle().getAttribute('aria-checked')).toBe('true')
    expect(document.body.textContent).toContain('After 1 minute')
    await desk.fire('lock', desk.lock)
    expect([...document.querySelectorAll('button')].map(nameOf)).not.toContain('After 1 minute')
  })
})

describe('the official Hermes app', () => {
  it('opens for more settings, only where it’s installed', async () => {
    await openPage('/settings/gateway')
    expect(document.body.textContent).not.toContain('Open Hermes for More Settings')
    desk.hermesApp = true
    const page = await openPage('/settings/gateway')
    await page.settle(10)
    await page.press('Open Hermes for More Settings')
    expect(desk.did).toContainEqual(['hermesSettings', undefined])
    desk.hermesApp = false
  })
})
