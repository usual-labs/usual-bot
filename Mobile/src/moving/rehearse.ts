/**
 * Trial 14: the move from today's iPhone app, on made-up things written by that app's own code
 * (`madeUp.json`) and put where it keeps them. What arrives goes beside this app's own things, under
 * other names, and is read back from the phone before it counts.
 */
import * as SecureStore from 'expo-secure-store'
import type { MacFiles } from '@/model/watch/moveOver'
import { sampleFiles } from '@/model/watch/moveOverSample'
import { safeWords, stopwatch, watch } from '@/model/watch/watch'
import { native } from '../../modules/old-app'
import { KeptText } from '../phone/keptText'
import { KeychainState } from '../phone/signIns'
import madeUp from './madeUp.json'
import { move, type Places, Stopped } from './move'

export interface Outcome {
  title: string
  passed: boolean
  words: string
}

const signInsKey = 'rehearsal'
const textFile = 'rehearsal.json'
const places = (): Places => ({ signIns: new KeychainState(signInsKey), text: new KeptText(textFile) })

/** Puts `things` in the old places, or keeps them here in the tests, which have none. */
async function asOldApp(things: MacFiles): Promise<() => Promise<MacFiles>> {
  if (!native) return async () => structuredClone(things)
  await native.put(JSON.stringify(things))
  return async () => JSON.parse(await native!.read()) as MacFiles
}

async function clean(things: MacFiles) {
  await native?.clear(Object.keys(things.defaults))
  await SecureStore.deleteItemAsync(signInsKey)
  new KeptText(textFile).forget()
}

/** What's on the phone now, read anew. */
async function arrived() {
  const { signIns, text } = places()
  const { gateways } = await signIns.read()
  const drafts = gateways.map(({ id }) => JSON.parse(text.getItem(`usualbot.drafts.${id}`) ?? '{}') as { texts?: Record<string, string>; outbox?: Record<string, unknown[]> })
  return {
    gateways: gateways.length,
    signedIn: gateways.filter(({ tokens }) => tokens).length,
    drafts: drafts.reduce((sum, { texts }) => sum + Object.keys(texts ?? {}).length, 0),
    unsent: drafts.reduce((sum, { outbox }) => sum + Object.values(outbox ?? {}).flat().length, 0)
  }
}

const said = ({ gateways, signedIn, drafts, unsent }: Awaited<ReturnType<typeof arrived>>) => `${gateways} gateways (${signedIn} signed in), ${drafts} drafts and ${unsent} unsent messages arrived`

const today = madeUp as MacFiles
const firstAddress = 'http://100.101.102.103:9119'
const older: MacFiles = {
  // From before there could be two gateways, and before quotes were kept.
  defaults: { gatewayAddress: firstAddress },
  drafts: { [Object.keys(today.drafts)[0]!]: JSON.stringify({ default: 'An older draft' }) },
  signIns: { [firstAddress]: today.signIns![firstAddress]! }
}
const broken: MacFiles = { ...today, drafts: { [Object.keys(today.drafts)[0]!]: '{"texts":{"default":"Not fin' } }

interface Case {
  title: string
  things: () => MacFiles | Promise<MacFiles>
  run: (read: () => Promise<MacFiles>) => Promise<string[]>
  expects: Awaited<ReturnType<typeof arrived>>
}

/** Every answer is what else went wrong. */
const cases: Case[] = [
  {
    title: 'From today’s version',
    things: () => today,
    run: async (read) => (await move(read, places()))?.left ?? ['It thought it had moved before.'],
    expects: { gateways: 2, signedIn: 2, drafts: 2, unsent: 3 }
  },
  {
    title: 'From a much older version',
    things: () => older,
    run: async (read) => (await move(read, places()))?.left ?? ['It thought it had moved before.'],
    expects: { gateways: 1, signedIn: 1, drafts: 1, unsent: 0 }
  },
  {
    title: 'Stopped twice on the way, then finished',
    things: () => today,
    run: async (read) => {
      for (const place of ['signIns', 'text'] as const) {
        await move(read, places(), place).catch((error: unknown) => {
          if (!(error instanceof Stopped)) throw error
        })
      }
      await move(read, places())
      return (await move(read, places())) === null ? [] : ['It moved again after it was done.']
    },
    expects: { gateways: 2, signedIn: 2, drafts: 2, unsent: 3 }
  },
  {
    title: 'With a damaged file of drafts',
    things: () => broken,
    run: async (read) => ((await move(read, places()))?.left.length === 1 ? [] : ['It didn’t say what it couldn’t bring.']),
    expects: { gateways: 2, signedIn: 2, drafts: 0, unsent: 0 }
  },
  {
    title: 'When the old things can’t be read',
    things: () => today,
    run: async () => {
      const refused = await move(() => Promise.reject(new Error('locked')), places()).then(
        () => false,
        () => true
      )
      return refused ? [] : ['It went on without them.']
    },
    expects: { gateways: 0, signedIn: 0, drafts: 0, unsent: 0 }
  },
  {
    title: 'A busy year: 400 chats with drafts',
    things: () => sampleFiles(400),
    run: async (read) => (await move(read, places()))?.left ?? ['It thought it had moved before.'],
    expects: { gateways: 2, signedIn: 0, drafts: 401, unsent: 3 }
  }
]

export async function rehearse(report: (outcomes: Outcome[]) => void): Promise<Outcome[]> {
  const outcomes: Outcome[] = []
  for (const { title, things, run, expects } of cases) {
    const made = await things()
    let outcome: Outcome
    try {
      await clean(made)
      const read = await asOldApp(made)
      const ms = stopwatch()
      const problems = await run(read)
      const took = ms()
      const came = await arrived()
      if (JSON.stringify(came) !== JSON.stringify(expects)) problems.push(`Expected: ${said(expects)}.`)
      outcome = { title, passed: problems.length === 0, words: [`${said(came)}, in ${took} ms.`, ...problems].join(' ') }
    } catch (error) {
      watch('problem.move', { words: safeWords(error) })
      outcome = { title, passed: false, words: error instanceof Error ? error.message : String(error) }
    }
    await clean(made).catch(() => undefined)
    watch('move.rehearsed', { case: outcomes.length + 1, passed: outcome.passed })
    outcomes.push(outcome)
    report([...outcomes])
  }
  return outcomes
}
