import { Directory, File, Paths } from 'expo-file-system'

/**
 * Named strings in one small file, as `localStorage`: read at once, written behind. It holds the only
 * copy of a draft or a message waiting to send, so a new version is written beside it and then takes
 * its place: `File.write` alone empties the file first, and stopped there, everything would be gone.
 * Its folder is one of those Swift keeps out of the phone's backups (`Backups.swift`).
 */
export class KeptText {
  private readonly file: File
  private readonly next: File
  private values: Record<string, string> | null = null
  private writing: Promise<void> = Promise.resolve()
  private isPlanned = false
  private failure: unknown = null

  constructor(name: string) {
    const folder = new Directory(Paths.document, 'Kept')
    folder.create({ idempotent: true, intermediates: true })
    this.file = new File(folder, name)
    this.next = new File(folder, `${name}.new`)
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

  /** Once everything so far is on the phone. Rejects when it couldn't be put there. */
  async saved(): Promise<void> {
    await this.writing
    if (this.failure !== null) throw this.failure
  }

  forget() {
    for (const file of [this.file, this.next]) if (file.exists) file.delete()
    this.values = null
  }

  private get all(): Record<string, string> {
    if (this.values) return this.values
    // The new one alone is there when the app was stopped between the two steps.
    for (const file of [this.file, this.next]) {
      const found = read(file)
      if (found === 'locked') return {}
      if (found) return (this.values = found)
    }
    return (this.values = {})
  }

  /** The changes of one moment are one write; a change during a write gets the next. */
  private save() {
    if (this.isPlanned) return
    this.isPlanned = true
    this.writing = this.writing.then(async () => {
      this.isPlanned = false
      // Not read yet, as the phone is locked: what's there stays, rather than what little is known now.
      if (!this.values) return
      try {
        await this.next.write(JSON.stringify(this.values))
        await new File(this.next.uri).move(this.file, { overwrite: true })
        this.failure = null
      } catch (error) {
        this.failure = error
        console.warn('[usual-bot] Couldn’t keep a setting', error)
      }
    })
  }
}

/** `locked`: it's there, but iOS gives it to nobody before the phone's first unlock since it started. */
function read(file: File): Record<string, string> | 'locked' | null {
  if (!file.exists) return null
  let text: string
  try {
    text = file.textSync()
  } catch {
    return 'locked'
  }
  try {
    return JSON.parse(text) as Record<string, string>
  } catch {
    return null
  }
}
