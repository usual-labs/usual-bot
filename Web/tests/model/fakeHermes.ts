import { FakeLink, fakeHTTP, profile } from './fakes'

/** A Hermes with the plugin at `version`, which an app that keeps it up to date put there unless `pinned` is null. */
export class FakeHermes {
  version: string
  /** What's on disk, which runs from the next restart. */
  installed: string
  pinned: string | null
  running: number | null = 0
  process = 1
  isDown = false
  /** It went down for the restart and hasn't come back. */
  staysDown = false
  installs: Array<Record<string, unknown>> = []
  restarts = 0
  refuses: string | null = null
  link = new FakeLink()
  onInstall = () => {}

  constructor({ version = '1.1.0', pinned = 'a'.repeat(40) }: { version?: string; pinned?: string | null } = {}) {
    this.version = this.installed = version
    this.pinned = pinned
    this.link.answers = {
      'profiles.list': () => ({ profiles: [profile('default')] }),
      'plugins.manage': (params) => {
        if (params.action === 'list') return { plugins: [{ name: 'usual-bot', status: 'enabled', version: this.installed, ...(this.pinned && { pinned_sha: this.pinned }) }] }
        if (params.action !== 'install') return { ok: true }
        if (this.refuses) throw new Error(this.refuses)
        this.installs.push(params)
        this.installed = '1.2.0'
        this.pinned = String(params.ref)
        this.onInstall()
        return { ok: true, restart_required: false }
      }
    }
  }

  http = fakeHTTP({
    'GET /api/plugins/usual-bot/settings': () => ({ version: this.version, devices: [], process: `p${this.process}` }),
    'GET /api/hermes/update/active-work': () => {
      if (this.running === null) throw new Error('No such route')
      return { count: this.running }
    },
    'POST /api/gateway/restart': () => {
      this.restarts++
      this.isDown = true
      return { ok: true }
    },
    'GET /api/status': () => {
      if (!this.isDown) return { gateway_running: true }
      if (!this.staysDown) this.comeBack()
      return { gateway_running: false }
    }
  })

  comeBack() {
    this.isDown = false
    this.process++
    this.version = this.installed
  }
}
