import { globalShortcut } from 'electron'
import { watch } from '../../../Web/src/model/watch/watch.js'
import type { PageIPC } from '../fromPage.js'
import type { RunsFile } from './runsFile.js'

export interface RunningTrial {
  number: number
  title: string
}

/** ⌃⌥⌘M from any app: "something's wrong now". Only while a trial runs, so it's nobody else's key otherwise. */
export const markKey = { accelerator: 'Control+Alt+Command+M', label: '⌃⌥⌘M' }

/** Which trial runs, as the main window's page says, and the key that marks a moment in it. */
export class TrialsDesk {
  running: RunningTrial | null = null

  constructor(
    ipc: PageIPC,
    runs: RunsFile,
    private readonly main: () => Electron.WebContents | null,
    private readonly changed: () => void,
    /** The smoke test takes no keys. */
    private readonly takesKeys: boolean
  ) {
    ipc.handle('desktop:read-runs', null as string | null, () => runs.read())
    ipc.on('desktop:write-runs', (text) => {
      if (!runs.write(text)) watch('problem.trials_not_saved')
    })
    ipc.on('desktop:running', (value) => this.set(value))
  }

  private set(value: unknown) {
    const { number, title } = (value ?? {}) as Partial<RunningTrial>
    this.running = typeof number === 'number' && typeof title === 'string' ? { number, title: title.slice(0, 100) } : null
    if (this.takesKeys) {
      globalShortcut.unregister(markKey.accelerator)
      if (this.running && !globalShortcut.register(markKey.accelerator, () => this.mark())) watch('trial.no_mark_key')
    }
    this.changed()
  }

  /** The page writes `trial.mark`; this line has the moment itself, if the page is stuck. */
  mark() {
    watch('mark.pressed')
    this.main()?.send('desktop:mark')
  }
}
