import { type ChildProcessWithoutNullStreams, spawn } from 'node:child_process'
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { app } from 'electron'
import { stopwatch, watch } from '../../../Web/src/model/watch/watch.js'
import { printed } from '../watch/logFile.js'
import { HelperLines, type HelperReply } from './helperLines.js'

/** Beside the app's own program, so macOS counts it as part of the app; in a checkout, where `swift build` puts it. */
export function helperPath(): string {
  return app.isPackaged ? join(process.resourcesPath, '..', 'MacOS', 'usual-bot-helper') : join(app.getAppPath(), 'helper', '.build', 'release', 'usual-bot-helper')
}

const answerMs = 5_000

/**
 * The Swift helper for what Electron can't do (Desktop/helper): one process, asked in lines. It
 * ends when its standard input closes, so it can't outlive the app. If it stops by itself it's
 * started again, up to a few times.
 */
export class Helper {
  /** What it said as it started; `null` until then, or without a helper. */
  ready: HelperReply | null = null
  private child: ChildProcessWithoutNullStreams | null = null
  private asked = 0
  private readonly waiting = new Map<number, (reply: HelperReply | null) => void>()
  private restarts = 0
  private stopping = false

  constructor(
    private readonly onKey: (reply: HelperReply) => void,
    private readonly onReady: () => void
  ) {}

  get isRunning() {
    return this.child !== null
  }

  start() {
    const path = helperPath()
    if (!existsSync(path)) {
      watch('helper.missing')
      return this.onReady()
    }
    const ms = stopwatch()
    const child = spawn(path, [], { stdio: 'pipe' })
    this.child = child
    const lines = new HelperLines()
    child.stdout.setEncoding('utf8').on('data', (text: string) => {
      for (const reply of lines.add(text)) this.heard(reply, ms)
    })
    child.stderr.setEncoding('utf8').on('data', (text: string) => {
      for (const words of printed(text)) watch('helper.err', { words })
    })
    child.stdin.on('error', () => undefined)
    child.on('error', () => watch('problem.helper_start'))
    child.on('exit', (code, signal) => {
      if (this.child !== child) return
      this.child = null
      for (const answer of this.waiting.values()) answer(null)
      this.waiting.clear()
      if (this.stopping) return
      watch('problem.helper_stopped', { code, signal, restarts: this.restarts })
      if (this.restarts++ < 3) setTimeout(() => this.start(), 1_000)
    })
  }

  private heard(reply: HelperReply, sinceStart: () => number) {
    if (reply.event === 'ready') {
      this.ready = reply
      watch('helper.ready', { ms: sinceStart(), accessibility: reply.accessibility, input_monitoring: reply.inputMonitoring, option_space_taken: reply.optionSpaceTaken })
      return this.onReady()
    }
    if (reply.event === 'key') return this.onKey(reply)
    if (reply.id === undefined) return
    this.waiting.get(reply.id)?.(reply)
    this.waiting.delete(reply.id)
  }

  /** Asks for one thing; `null` when there's no helper, or it didn't answer in time. */
  ask(what: string, details: { key?: string; permission?: string } = {}): Promise<HelperReply | null> {
    const child = this.child
    if (!child) return Promise.resolve(null)
    const id = ++this.asked
    const ms = stopwatch()
    return new Promise((resolve) => {
      const late = setTimeout(() => {
        this.waiting.delete(id)
        watch('helper.no_answer', { what, ms: ms() })
        resolve(null)
      }, answerMs)
      this.waiting.set(id, (reply) => {
        clearTimeout(late)
        // The helper's own time, and the way there and back.
        watch('helper.answered', { what, ok: reply?.ok, why: reply?.why, ms: reply?.ms, there_and_back_ms: ms() })
        resolve(reply)
      })
      child.stdin.write(JSON.stringify({ id, do: what, ...details }) + '\n')
    })
  }

  stop() {
    this.stopping = true
    this.child?.stdin.end()
  }
}
