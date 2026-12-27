/**
 * What iOS says about a crash, kept on this phone and offered to you once (`CrashReports.swift`). iOS
 * hands its reports to Swift, which leaves them beside the log (`modules/trial-watch`). Only what's
 * listed here is kept of one, so what Apple adds later stays out, even when it would have been harmless.
 */
import * as Crypto from 'expo-crypto'
import { Directory, File, Paths } from 'expo-file-system'
import { local } from '@/lib/storage'
import { Observable } from '@/model/observable'
import { safeWords, watch } from '@/model/watch/watch'
import { native } from '../../modules/trial-watch'

const keptDays = 30
const keptCount = 5
const keepKey = 'crash.keep'
/** The reports you've been offered, by ID. */
const offeredKey = 'crash.offered'
/** The one on the card now. A crash before the app has started again is likely its own doing: it isn't offered twice. */
const offeringKey = 'crash.offering'
const runKey = 'crash.run'

type Fields = Record<string, unknown>

export interface CrashReport {
  id: string
  /** Milliseconds since 1970. */
  at: number
  text: string
}

const logFolder = () => new Directory(Paths.document, 'Log')
const keptFolder = () => new Directory(Paths.document, 'Crash Reports')
const kind = 'Usual Bot crash report'

class CrashReports extends Observable {
  kept: CrashReport[] = []
  /** How far the run before this one got. */
  private readonly previous = local.get(runKey)
  private looking: Promise<void> | null = null

  private isStarted = false

  start() {
    if (this.isStarted) return
    this.isStarted = true
    void this.look()
    // iOS's reports come a moment after the app has started.
    native?.addListener('onLine', ({ event }) => event === 'problem.report' && void this.look())
  }

  get keeps() {
    return local.get(keepKey) !== 'no'
  }

  setKeeps(keeps: boolean) {
    local.set(keepKey, keeps ? null : 'no')
    this.changed()
    void this.look()
  }

  /** The app's screens begin to show. */
  opening() {
    const offering = local.get(offeringKey)
    if (this.previous === 'running' && offering) this.markOffered([offering])
    local.set(runKey, 'running')
  }

  opened() {
    local.set(runKey, 'started')
  }

  /** The newest you haven't been offered. */
  get card(): CrashReport | null {
    if (!this.keeps) return null
    const offered = new Set(local.getJSON<string[]>(offeredKey, []))
    return this.kept.find(({ id }) => !offered.has(id)) ?? null
  }

  offer({ id }: CrashReport) {
    local.set(offeringKey, id)
  }

  /** One card covers them all. */
  putAway() {
    this.markOffered(this.kept.map(({ id }) => id))
    this.changed()
  }

  private markOffered(ids: string[]) {
    local.setJSON(offeredKey, [...new Set([...local.getJSON<string[]>(offeredKey, []), ...ids])])
    local.set(offeringKey, null)
  }

  /** A copy to share, with a name that says what it is. */
  copy({ at, text }: CrashReport): string {
    const folder = new Directory(Paths.cache, 'Crash Report Share')
    if (folder.exists) folder.delete()
    folder.create({ intermediates: true })
    const file = new File(folder, `Usual Bot crash report ${stamp(at)}.json`)
    file.write(text)
    return file.uri
  }

  deleteAll() {
    for (const folder of [logFolder(), keptFolder()]) for (const file of reportsIn(folder)) file.delete()
    this.kept = []
    this.changed()
  }

  look(): Promise<void> {
    this.looking ??= this.read()
      .catch((error: unknown) => void watch('problem.crash_reports', { words: safeWords(error) }))
      .finally(() => (this.looking = null))
    return this.looking
  }

  private async read() {
    const known = new Set(reportsIn(keptFolder()).map(({ name }) => name))
    for (const raw of reportsIn(logFolder())) {
      const payload = parsed(await raw.text())
      if (!payload || !Array.isArray(payload.crashDiagnostics) || payload.crashDiagnostics.length === 0) continue
      for (const report of this.keeps ? redactedCrashes(payload, this.previous ? 'ended uncleanly' : 'unknown') : []) {
        const text = JSON.stringify(report, null, 2)
        const name = `report-${await Crypto.digestStringAsync(Crypto.CryptoDigestAlgorithm.SHA256, text)}.json`
        if (known.has(name)) continue
        keptFolder().create({ intermediates: true, idempotent: true })
        new File(keptFolder(), name).write(text)
        known.add(name)
      }
      // What it said of the crash is kept now, or not wanted. Freezes stay, for the trial.
      const { crashDiagnostics: _, ...rest } = payload
      if (Object.values(rest).some(Array.isArray)) raw.write(JSON.stringify(rest))
      else raw.delete()
    }
    const found: CrashReport[] = []
    for (const file of reportsIn(keptFolder())) {
      const text = await file.text()
      const report = parsed(text)
      const at = report?.kind === kind ? crashedAt(report) : null
      if (at === null) file.delete()
      else found.push({ id: file.name.replace(/^report-|\.json$/g, ''), at, text })
    }
    found.sort((a, b) => b.at - a.at)
    const oldest = Date.now() - keptDays * 86_400_000
    const kept = found.filter(({ at }, index) => index < keptCount && at >= oldest)
    for (const { id } of found) if (!kept.some((report) => report.id === id)) new File(keptFolder(), `report-${id}.json`).delete()
    if (JSON.stringify(kept) === JSON.stringify(this.kept)) return
    this.kept = kept
    watch('crash_reports', { kept: kept.length })
    this.changed()
  }
}

export const crashReports = new CrashReports()

const reportsIn = (folder: Directory) => (folder.exists ? folder.list().filter((item): item is File => item instanceof File && /^report-.*\.json$/.test(item.name)) : [])

function parsed(text: string): Fields | null {
  try {
    const value: unknown = JSON.parse(text)
    return typeof value === 'object' && value !== null ? (value as Fields) : null
  } catch {
    return null
  }
}

/** Apple writes `2026-12-24 10:41:00 +0000`. */
function crashedAt(report: Fields): number | null {
  const said = report.timeStampEnd ?? report.timeStampBegin
  const [, day, time, zone = '+0000'] = (typeof said === 'string' && /^(\d{4}-\d\d-\d\d)[ T](\d\d:\d\d:\d\d)\s*([+-]\d\d:?\d\d)?/.exec(said)) || []
  if (!day) return null
  const at = Date.parse(`${day}T${time}${zone.replace(/^(...):?(..)$/, '$1:$2')}`)
  return Number.isNaN(at) ? null : at
}

const two = (value: number) => String(value).padStart(2, '0')
function stamp(at: number): string {
  const date = new Date(at)
  return `${date.getFullYear()}-${two(date.getMonth() + 1)}-${two(date.getDate())} ${two(date.getHours())}.${two(date.getMinutes())}`
}

// MARK: - What of Apple's report is kept

/** Not `regionFormat` (where you are), `pid` or free text. */
const keptMeta = ['appVersion', 'appBuildVersion', 'osVersion', 'deviceType', 'platformArchitecture', 'bundleIdentifier', 'isTestFlightApp', 'exceptionType', 'exceptionCode', 'signal']
/** Names and types only: the rest can quote a chat, a host or a token. */
const keptReason = ['exceptionName', 'exceptionType', 'className']
const keptFrame = ['binaryName', 'binaryUUID', 'address', 'offsetIntoBinaryTextSegment', 'sampleCount']

const fieldsOf = (value: unknown): Fields => (typeof value === 'object' && value !== null && !Array.isArray(value) ? (value as Fields) : {})
const rowsOf = (value: unknown): Fields[] => (Array.isArray(value) ? value.map(fieldsOf) : [])
const only = (from: Fields, names: string[]): Fields => Object.fromEntries(names.filter((name) => name in from).map((name) => [name, from[name]]))

export function redactedCrashes(payload: Fields, previousRun: string): Fields[] {
  return rowsOf(payload.crashDiagnostics).map((crash) => {
    const meta = fieldsOf(crash.diagnosticMetaData)
    const tree = fieldsOf(crash.callStackTree)
    return {
      kind,
      previousRun,
      ...only(payload, ['timeStampBegin', 'timeStampEnd']),
      diagnosticMetaData: {
        ...only(meta, keptMeta),
        ...(meta.exceptionReason ? { exceptionReason: only(fieldsOf(meta.exceptionReason), keptReason) } : {}),
        ...(typeof meta.terminationReason === 'string' ? { terminationReason: scrubbed(meta.terminationReason) } : {})
      },
      callStackTree: {
        ...only(tree, ['callStackPerThread']),
        callStacks: rowsOf(tree.callStacks).map((stack) => ({ ...only(stack, ['threadAttributed']), callStackRootFrames: rowsOf(stack.callStackRootFrames).map(frame) }))
      }
    }
  })
}

const frame = (from: Fields): Fields => ({ ...only(from, keptFrame), ...(Array.isArray(from.subFrames) ? { subFrames: rowsOf(from.subFrames).map(frame) } : {}) })

/** Mail and IP addresses, paths and host names go, and all of it when it's long. */
const giveaways = [/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g, /\b(?:\d{1,3}\.){3}\d{1,3}\b/g, /\b(?:[A-Fa-f0-9]{1,4}:){2,7}[A-Fa-f0-9]{1,4}\b/g, /(?:\/|\\\\)\S+/g, /\b(?:[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?\.)+[A-Za-z]{2,}\b/g]
export const scrubbed = (words: string) => (words.length > 200 ? '[removed]' : giveaways.reduce((text, pattern) => text.replace(pattern, '[removed]'), words))
