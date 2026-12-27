// @vitest-environment jsdom
/** The Hermes on this Mac, offered on the Welcome and connect screens of Usual Bot Desktop. */
import './browser'
import { desk } from './desktopBridge'
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ConnectView } from '@/features/connect/ConnectView'
import { FirstRunFlow } from '@/features/connect/Welcome'
import { AppModel } from '@/model/AppModel'
import { AppProvider } from '@/model/react'
import { hermesHereDetail } from '@/features/connect/ThisMac'
import type { AppInfo, GatewaySummary } from '@shared/api'
import type { HermesHere } from '@shared/desktop'

const info = { demo: false, gateways: [], allowedGateways: [], build: { version: '1.0', build: 1, commit: '' } } as AppInfo
const ready: HermesHere = { address: 'http://127.0.0.1:9120', version: '0.23.6', signInRequired: true, canSignIn: true }
const withoutSignIn: HermesHere = { ...ready, signInRequired: false, canSignIn: false }

const calls: Array<{ path: string; method: string; body: unknown }> = []
const cleanups: Array<() => void> = []

beforeEach(() => {
  calls.length = 0
  vi.useFakeTimers()
  vi.stubGlobal('fetch', async (path: string, init: RequestInit = {}) => {
    calls.push({ path, method: init.method ?? 'GET', body: init.body ? JSON.parse(init.body as string) : undefined })
    if (path === '/api/gateways') return Response.json({ id: 'new', name: 'Hermes', address: ready.address, signedIn: false })
    if (path.endsWith('/providers')) return Response.json([{ name: 'basic', password: true }])
    return Response.json({})
  })
})
afterEach(() => {
  cleanups.splice(0).forEach((clean) => clean())
  document.body.innerHTML = ''
  desk.hermesHere = null
  vi.unstubAllGlobals()
  vi.useRealTimers()
})

async function draw(content: (app: AppModel) => React.ReactNode, gateways: GatewaySummary[] = []) {
  const app = new AppModel({ ...info, gateways })
  const root = createRoot(document.body.appendChild(document.createElement('div')))
  await act(async () => root.render(<AppProvider app={app}>{content(app)}</AppProvider>))
  cleanups.push(() => act(() => root.unmount()))
  return app
}
const later = (ms: number) => act(async () => void (await vi.advanceTimersByTimeAsync(ms)))
const text = () => document.body.textContent ?? ''
const press = async (name: string) => {
  const button = [...document.querySelectorAll('button')].find((button) => button.textContent?.trim().includes(name))
  if (!button) throw new Error(`No ${name}: ${text()}`)
  await act(async () => button.click())
  await later(0)
}

describe('the connect screen', () => {
  it('offers the Hermes on this Mac above the address, and connects to it in one click', async () => {
    desk.hermesHere = ready
    await draw(() => <ConnectView info={info} onChange={() => undefined} />)
    expect(text()).toContain('On this Mac')
    expect(text()).toContain('Hermes 0.23.6')
    expect(text()).toContain('Or type its address')
    await press('This Mac')
    expect(calls[0]).toEqual({ path: '/api/gateways', method: 'POST', body: { address: 'http://127.0.0.1:9120' } })
    expect(document.querySelector('#password')).not.toBeNull()
  })

  it('shows nothing of it when none answers', async () => {
    await draw(() => <ConnectView info={info} onChange={() => undefined} />)
    expect(text()).not.toContain('On this Mac')
    expect(text()).toContain('Gateway address')
  })

  it('keeps a gateway that was here before when you go back from its sign-in', async () => {
    desk.hermesHere = ready
    const kept: GatewaySummary = { id: 'new', name: 'Hermes', address: ready.address, signedIn: false }
    await draw(() => <ConnectView info={{ ...info, gateways: [kept] }} onChange={() => undefined} />)
    await press('This Mac')
    await press('Use another gateway')
    expect(calls.some((call) => call.method === 'DELETE')).toBe(false)
  })

  it('says what to change in one it can’t sign in to', async () => {
    desk.hermesHere = withoutSignIn
    await draw(() => <ConnectView info={info} onChange={() => undefined} />)
    expect(text()).toContain('Hermes 0.23.6 · Turn on Web Access in Hermes')
    expect([...document.querySelectorAll('button')].some((button) => button.textContent?.includes('This Mac'))).toBe(false)
    expect(hermesHereDetail({ ...withoutSignIn, signInRequired: true })).toBe('Hermes 0.23.6 · Update Hermes to connect')
  })
})

describe('the Welcome', () => {
  const welcome = () => draw((app) => <FirstRunFlow app={app} info={info} onChange={() => undefined} />)

  it('puts it on top once Web Access is on, without a click', async () => {
    await welcome()
    expect(text()).toContain('How are you starting?')
    desk.hermesHere = withoutSignIn
    await later(4_000)
    expect(text()).toContain('Hermes is on this Mac')
    expect(text()).toContain('In Hermes: Settings › Web Access › Start.')
    expect(text()).toContain('I use Hermes somewhere else')
    desk.hermesHere = ready
    await later(4_000)
    await press('Connect')
    expect(calls[0]?.body).toEqual({ address: 'http://127.0.0.1:9120' })
  })

  it('connects from Get Hermes once one that wasn’t there becomes ready, and not to one that was', async () => {
    await welcome()
    await press('I’m new to this')
    expect(text()).toContain('Looking for Hermes on this Mac. Connects once it’s ready.')
    desk.hermesHere = withoutSignIn
    await later(3_000)
    expect(text()).toContain('Hermes is running. Turn on Web Access to connect.')
    desk.hermesHere = ready
    await later(3_000)
    expect(calls[0]?.path).toBe('/api/gateways')
    await press('Back')
    calls.length = 0
    await later(9_000)
    expect(text()).toContain('Hermes is ready on this Mac.')
    expect(calls).toEqual([])
  })
})
