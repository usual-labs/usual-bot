/**
 * The trials of Usual Bot in Electron and React Native, as the apps run them: what to do, what was
 * measured meanwhile, and whether it felt right. The log (`watch.ts`) has every step; this keeps
 * one summary for each time a trial ran.
 */
import { uuid } from '@/gateway/json'
import { Observable } from '@/model/observable'
import { onWatch, watch, type WatchLine } from '@/model/watch/watch'

export interface Trial {
  id: string
  /** Its number in the plan, so "trial 4" means the same everywhere. */
  number: number
  title: string
  /** What to do, in order. */
  steps: string[]
  /** What counts as passed. */
  passes: string
  /** Why it can't run yet, when it can't. */
  waitsFor?: string
}

export type Verdict = 'right' | 'wrong'

/** What was measured while a trial ran. Times are in ms, memory in MB. */
export interface Measures {
  hangs: number
  worstHang: number
  late: number
  worstLate: number
  drops: number
  problems: number
  /** Slowest and middle time a chat took to show. */
  chatsShown: number[]
  /** From sending to a reply's first word. */
  firstWords: number[]
  /** The worst scroll's share of frames that came late, in percent. */
  worstScroll: number
  mostMemory: number
  batteryFrom: number | null
  batteryTo: number | null
  heat: string | null
  soundRestarts: number
  soundInterruptions: number
  marks: number
}

export interface TrialRun {
  key: string
  trial: string
  started: number
  ended: number | null
  verdict: Verdict | null
  note: string
  measures: Measures
}

export interface TrialStore {
  read(): TrialRun[]
  write(runs: TrialRun[]): void
}

export const noMeasures = (): Measures => ({
  hangs: 0,
  worstHang: 0,
  late: 0,
  worstLate: 0,
  drops: 0,
  problems: 0,
  chatsShown: [],
  firstWords: [],
  worstScroll: 0,
  mostMemory: 0,
  batteryFrom: null,
  batteryTo: null,
  heat: null,
  soundRestarts: 0,
  soundInterruptions: 0,
  marks: 0
})

const heats = ['nominal', 'fair', 'serious', 'critical']
const kept = 200

/** Adds one line of the log to what a trial measured. */
export function measure(measures: Measures, { event, fields }: WatchLine) {
  const number = (key: string) => (typeof fields[key] === 'number' ? fields[key] : null)
  const ms = number('ms') ?? 0
  if (event === 'hang') {
    measures.hangs++
    measures.worstHang = Math.max(measures.worstHang, ms)
  } else if (event === 'code.late') {
    measures.late++
    measures.worstLate = Math.max(measures.worstLate, ms)
  } else if (event === 'link.dropped' && fields.attempt === 0) measures.drops++
  else if (event === 'call.failed' || event.startsWith('problem.')) measures.problems++
  else if (event === 'chat.shown' && measures.chatsShown.length < kept) measures.chatsShown.push(ms)
  else if (event === 'turn.first' && measures.firstWords.length < kept) measures.firstWords.push(ms)
  else if (event === 'scroll.done') measures.worstScroll = Math.max(measures.worstScroll, number('late_percent') ?? 0)
  else if (event === 'sound.restarted') measures.soundRestarts++
  else if (event === 'sound.interrupted') measures.soundInterruptions++
  else if (event === 'trial.mark') measures.marks++
  else if (event === 'sample') {
    measures.mostMemory = Math.max(measures.mostMemory, number('memory_mb') ?? 0)
    const battery = number('battery')
    if (battery !== null) {
      measures.batteryFrom ??= battery
      measures.batteryTo = battery
    }
    const heat = typeof fields.heat === 'string' ? fields.heat : null
    if (heat && heats.indexOf(heat) > heats.indexOf(measures.heat ?? '')) measures.heat = heat
  }
}

const middle = (values: number[]) => [...values].sort((a, b) => a - b)[Math.floor(values.length / 2)] ?? 0
const seconds = (ms: number) => (ms < 1000 ? `${Math.round(ms)} ms` : `${(ms / 1000).toFixed(1)} s`)

/** What was measured, in a few short lines. Only what there was. */
export function measuredWords(measures: Measures): string[] {
  const { chatsShown, firstWords } = measures
  return [
    chatsShown.length > 0 && `Chats opened in ${seconds(middle(chatsShown))}, slowest ${seconds(Math.max(...chatsShown))}`,
    firstWords.length > 0 && `First words after ${seconds(middle(firstWords))}, slowest ${seconds(Math.max(...firstWords))}`,
    measures.hangs > 0 && `Froze ${measures.hangs}×, longest ${seconds(measures.worstHang)}`,
    measures.late > 0 && `Code was late ${measures.late}×, longest ${seconds(measures.worstLate)}`,
    measures.worstScroll > 0 && `Worst scroll: ${Math.round(measures.worstScroll)}% of frames late`,
    measures.drops > 0 && `Lost the gateway ${measures.drops}×`,
    measures.problems > 0 && `${measures.problems} failures in the log`,
    measures.soundRestarts > 0 && `Sound restarted ${measures.soundRestarts}×`,
    measures.soundInterruptions > 0 && `Sound interrupted ${measures.soundInterruptions}×`,
    measures.mostMemory > 0 && `Memory up to ${Math.round(measures.mostMemory)} MB`,
    measures.batteryFrom !== null && measures.batteryTo !== null && measures.batteryFrom !== measures.batteryTo && `Battery ${measures.batteryFrom}% to ${measures.batteryTo}%`,
    measures.heat !== null && measures.heat !== 'nominal' && `Got warm (${measures.heat})`,
    measures.marks > 0 && `${measures.marks} ${measures.marks === 1 ? 'moment' : 'moments'} marked`
  ].filter((words): words is string => typeof words === 'string')
}

/** The runs so far and the one under way, which goes on when the app starts again. */
export class Trials extends Observable {
  runs: TrialRun[]
  private saving: ReturnType<typeof setTimeout> | null = null

  constructor(
    readonly list: Trial[],
    private readonly store: TrialStore
  ) {
    super()
    this.runs = store.read()
    onWatch((line) => {
      const run = this.running
      if (!run) return
      measure(run.measures, line)
      this.saving ??= setTimeout(() => this.save(), 5_000)
    })
  }

  get running(): TrialRun | null {
    return this.runs.find((run) => run.ended === null) ?? null
  }

  trial(id: string): Trial | null {
    return this.list.find((trial) => trial.id === id) ?? null
  }

  /** The last time it ran to its end. */
  last(id: string): TrialRun | null {
    return this.runs.findLast((run) => run.trial === id && run.ended !== null) ?? null
  }

  start(id: string) {
    if (this.running) this.end(null, '')
    this.runs = [...this.runs, { key: uuid(), trial: id, started: Date.now(), ended: null, verdict: null, note: '', measures: noMeasures() }].slice(-kept)
    watch('trial.start', { trial: id, number: this.trial(id)?.number })
    this.save()
  }

  /** "Something's wrong now": a place in the log to look at. */
  mark() {
    watch('trial.mark', { trial: this.running?.trial ?? 'none' })
    this.save()
  }

  /** `verdict` is `null` when another trial took its place. */
  end(verdict: Verdict | null, note: string) {
    const run = this.running
    if (!run) return
    run.ended = Date.now()
    run.verdict = verdict
    run.note = note.trim()
    watch('trial.end', { trial: run.trial, verdict: verdict ?? 'stopped', ms: run.ended - run.started, noted: run.note !== '' })
    this.save()
  }

  private save() {
    if (this.saving) clearTimeout(this.saving)
    this.saving = null
    this.store.write(this.runs)
    this.changed()
  }
}
