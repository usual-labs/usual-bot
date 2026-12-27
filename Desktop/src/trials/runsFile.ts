import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { dirname } from 'node:path'

/** What each trial measured and how it felt (`Trials` in Web/src/model/watch/trials.ts), beside the app's other data. */
const mostBytes = 5 * 1024 * 1024

export class RunsFile {
  constructor(private readonly path: string) {}

  read(): string | null {
    try {
      return readFileSync(this.path, 'utf8')
    } catch {
      return null
    }
  }

  /** `false` when it isn't a list, or couldn't be written. The file is replaced whole, so a crash leaves the old one. */
  write(text: unknown): boolean {
    if (typeof text !== 'string' || text.length > mostBytes) return false
    try {
      if (!Array.isArray(JSON.parse(text))) return false
      mkdirSync(dirname(this.path), { recursive: true })
      const temporary = `${this.path}.tmp`
      writeFileSync(temporary, text)
      renameSync(temporary, this.path)
      return true
    } catch {
      return false
    }
  }
}
