// @vitest-environment jsdom
/** Port of the first-run parts of HermesKitTests/CheckupTests.swift and CloudMachinesTests.swift, and of BotStarters' naming. */
import { beforeEach, describe, expect, it } from 'vitest'
import type { GatewaySummary } from '@shared/api'
import type { AppModel } from '@/model/AppModel'
import { botStarters, pickStarter, starterSuggestions } from '@/model/bots/botStarters'
import { cloudMachine, readListing } from '@/model/cloud/CloudMachines'
import { FirstRun } from '@/model/firstRun'

type Listener = (gateway: GatewaySummary) => void

/** Only the event First Run listens to. */
function fakeApp() {
  const listeners: Listener[] = []
  const app = { events: { on: (_: string, listener: Listener) => listeners.push(listener) } } as unknown as AppModel
  return { app, add: (gateway: GatewaySummary) => listeners.forEach((listener) => listener(gateway)) }
}

const work: GatewaySummary = { id: 'work', name: 'Hermes', address: 'https://hermes.example.com', signedIn: true }

describe('after signing in', () => {
  beforeEach(() => window.localStorage.clear())

  it('shows You’re In once per address in this browser', () => {
    const { app, add } = fakeApp()
    const run = new FirstRun(app)
    add(work)
    expect(run.youreIn).toBe('work')
    run.closeYoureIn()
    add({ ...work, id: 'again' })
    expect(run.youreIn).toBeNull()
  })

  it('opens Bring Over instead, for someone moving from another bot', () => {
    const { app, add } = fakeApp()
    const run = new FirstRun(app)
    run.choose('moving')
    add(work)
    expect(run.requestedBringOver).toBe(true)
    expect(run.youreIn).toBeNull()
    expect(run.path).toBeNull()
  })

  it('asks what their first Bot should help with, for someone new', () => {
    const { app, add } = fakeApp()
    const run = new FirstRun(app)
    run.choose('new')
    add(work)
    expect(run.requestedFirstBot).toBe(true)
    expect(run.youreIn).toBeNull()
    // The address still counts as seen, so a later sign-in there shows nothing.
    run.closeFirstBot()
    add({ ...work, id: 'later' })
    expect(run.youreIn).toBeNull()
  })
})

describe('starters', () => {
  it('names the Bot after the first free character, then numbers the first', () => {
    const research = botStarters.find((starter) => starter.id === 'research')!
    expect(pickStarter(research, new Set())).toEqual({ name: 'Pip', character: 'pip' })
    expect(pickStarter(research, new Set(['pip']))).toEqual({ name: 'Sift', character: 'sift' })
    expect(pickStarter(research, new Set(['pip', 'sift', 'lumen']))).toEqual({ name: 'Pip 2', character: 'pip' })
  })

  it('offers a starter’s things to try, and Just chat’s for a Bot no starter made', () => {
    const coding = botStarters.find((starter) => starter.id === 'coding')!
    expect(starterSuggestions(coding.role)).toEqual(coding.suggestions)
    expect(starterSuggestions('Watches the build.')).toEqual(botStarters.find((starter) => starter.id === 'chat')!.suggestions)
  })
})

describe('Hermes Cloud listing', () => {
  const account = { account: { id: 'acct' }, listedAt: 1 }

  it('reads running, asleep and starting machines, leaving out the Hermes asked and missing ones', () => {
    const read = readListing(
      {
        accounts: [
          {
            ...account,
            machines: [
              { id: 'a', name: 'Studio', status: 'RUNNING', dashboardUrl: 'https://studio.hermes.example.com' },
              { id: 'b', name: 'Night', status: 'STOPPED', asleep: true },
              { id: 'c', name: '', status: 'STARTING' },
              { id: 'self', status: 'RUNNING', self: true },
              { id: 'gone', status: 'RUNNING', missing: true }
            ]
          }
        ]
      },
      { kind: 'hidden' }
    )
    expect(read.phase).toEqual({ kind: 'ready' })
    expect(read.machines?.map((machine) => [machine.id, machine.name, machine.state, machine.address])).toEqual([
      ['a', 'Studio', 'running', 'https://studio.hermes.example.com'],
      ['b', 'Night', 'asleep', null],
      ['c', 'c', 'starting', null]
    ])
  })

  it('asks for a Nous sign-in when there’s no account, or Nous refuses it', () => {
    expect(readListing({ accounts: [] }, { kind: 'hidden' }).phase).toEqual({ kind: 'needsSignIn' })
    expect(readListing({ accounts: [{ ...account, errorCode: 'portal_signin_required' }] }, { kind: 'ready' }).phase).toEqual({ kind: 'needsSignIn' })
  })

  it('keeps the last good list when a listing fails, and says so when there was none', () => {
    const failed = { accounts: [{ ...account, machines: [], error: 'Nous didn’t answer.' }] }
    expect(readListing(failed, { kind: 'ready' })).toMatchObject({ phase: { kind: 'ready' }, machines: null })
    expect(readListing(failed, { kind: 'hidden' }).phase).toEqual({ kind: 'failed', message: 'Nous didn’t answer.' })
  })

  it('waits while the Hermes makes its first list', () => {
    expect(readListing({ accounts: [{ account: { id: 'acct' }, machines: [] }] }, { kind: 'hidden' }).listing).toBe(true)
    expect(cloudMachine({ id: 'x', status: 'RUNNING', dashboardUrl: 'javascript:alert(1)' }, 'acct')?.address).toBeNull()
  })
})
