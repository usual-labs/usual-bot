import { File, Paths } from 'expo-file-system'

/** Named strings in one small file, as `localStorage`: read at once, written behind. */
export class KeptText {
  private readonly file: File
  private values: Record<string, string> | null = null
  private writing: Promise<void> | null = null

  constructor(name: string) {
    this.file = new File(Paths.document, name)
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

  private get all(): Record<string, string> {
    if (this.values) return this.values
    try {
      this.values = this.file.exists ? (JSON.parse(this.file.textSync()) as Record<string, string>) : {}
    } catch {
      this.values = {}
    }
    return this.values
  }

  /** The changes of one moment are one write; a change during a write gets the next. */
  private save() {
    this.writing ??= Promise.resolve()
      .then(() => {
        this.writing = null
        return this.file.write(JSON.stringify(this.all))
      })
      .catch((error: unknown) => console.warn('[usual-bot] Couldn’t keep a setting', error))
  }
}
