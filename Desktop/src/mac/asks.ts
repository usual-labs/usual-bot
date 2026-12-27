import { mkdirSync, readdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import type { DesktopAnswer, DesktopAsk } from '../../../Web/shared/desktopTrials.js'

/**
 * How Shortcuts talks with the app (Desktop/extensions/Shared/Asks.swift): the extension leaves
 * `Asks/<id>.json` in the folder they share, and waits for `Answers/<id>.json`. It takes its question
 * back when it stops waiting, so one it gave up on is never done later.
 */
const kinds: ReadonlyArray<DesktopAsk['do']> = ['message', 'ask', 'open', 'call', 'routines', 'runRoutine']
const isId = (name: string) => /^[0-9a-f-]{36}$/i.test(name)
const mostText = 100_000
/** An answer nobody read: the extension was gone by then. */
const oldMs = 10 * 60_000

const asksIn = (folder: string) => join(folder, 'Asks')
const answersIn = (folder: string) => join(folder, 'Answers')

/** The two folders, so they can be watched; answers left from another day go. */
export function prepareAsks(folder: string, now = Date.now()) {
  for (const path of [asksIn(folder), answersIn(folder)]) mkdirSync(path, { recursive: true })
  for (const name of readdirSync(answersIn(folder))) {
    const path = join(answersIn(folder), name)
    if (now - statSync(path).mtimeMs > oldMs) rmSync(path, { force: true })
  }
}

/** Takes each question once. */
export function takeAsks(folder: string, now = Date.now()): DesktopAsk[] {
  let names: string[]
  try {
    names = readdirSync(asksIn(folder))
  } catch {
    return []
  }
  return names.flatMap((name) => {
    const id = name.replace(/\.json$/, '')
    // Written whole under another name first.
    if (!name.endsWith('.json') || !isId(id)) return []
    const path = join(asksIn(folder), name)
    try {
      const raw = JSON.parse(readFileSync(path, 'utf8')) as Record<string, unknown>
      // Gone means the extension took it back meanwhile.
      rmSync(path)
      const words = (key: string) => (typeof raw[key] === 'string' ? (raw[key] as string) : '')
      const what = kinds.find((kind) => kind === raw.do)
      const until = typeof raw.until === 'number' ? raw.until * 1_000 : 0
      if (!what || until <= now) return []
      return [{ id, do: what, gateway: words('gateway') || null, chat: words('chat'), text: words('text').slice(0, mostText), routine: words('routine'), until }]
    } catch {
      rmSync(path, { force: true })
      return []
    }
  })
}

export function writeAnswer(folder: string, id: unknown, answer: DesktopAnswer) {
  if (typeof id !== 'string' || !isId(id)) return
  writeWhole(join(answersIn(folder), `${id}.json`), JSON.stringify(answer))
}

/** Never read half written. */
export function writeWhole(path: string, data: string | Uint8Array) {
  writeFileSync(`${path}.tmp`, data)
  renameSync(`${path}.tmp`, path)
}
