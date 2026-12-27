import { File, Paths } from 'expo-file-system'

/**
 * Named strings in one small file, as `localStorage`: read at once, written behind. It holds the only
 * copy of a draft or a message waiting to send, so a new version is written beside it and then takes
 * its place: `File.write` alone empties the file first, and stopped there, everything would be gone.
 */
export class KeptText {
  private readonly file: File
  private readonly next: File
  private values: Record<string, string> | null = null
  private writing: Promise<void> = Promise.resolve()
  private isPlanned = false

  constructor(name: string) {
    this.file = new File(Paths.document, name)
    this.next = new File(Paths.document, `${name}.new`)
  }

  getItem(key: string): string | null {
    return this.all[key] ?? null
  }

  setItem(key: string, value: string) {
    if (this.all[key] === value) return
    this.all[key] = value
    this.save()
  }

  removeItem(key: string) {
    if (!(key in this.all)) return
    delete this.all[key]
    this.save()
  }

  /** Once everything so far is on the phone. */
  saved(): Promise<void> {
    return this.writing
  }

  forget() {
    for (const file of [this.file, this.next]) if (file.exists) file.delete()
    this.values = null
  }

  private get all(): Record<string, string> {
    // The new one alone is there when the app was stopped between the two steps.
    this.values ??= read(this.file) ?? read(this.next) ?? {}
    return this.values
  }

  /** The changes of one moment are one write; a change during a write gets the next. */
  private save() {
    if (this.isPlanned) return
    this.isPlanned = true
    this.writing = this.writing.then(async () => {
      this.isPlanned = false
      try {
        await this.next.write(JSON.stringify(this.all))
        await new File(this.next.uri).move(this.file, { overwrite: true })
      } catch (error) {
        console.warn('[usual-bot] Couldn’t keep a setting', error)
      }
    })
  }
}

function read(file: File): Record<string, string> | null {
  try {
    return file.exists ? (JSON.parse(file.textSync()) as Record<string, string>) : null
  } catch {
    return null
  }
}
