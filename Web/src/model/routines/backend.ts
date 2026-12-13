/** Port of HermesKit/Routines/RoutineBackend.swift. */
import { type HTTPSource, escapePart, isStatus, profilePath, requireHTTP } from '@/model/profile/http'
import { deliveryApps, type DeliveryTarget, type RoutineFeatures } from '@/model/routines/features'
import { isObject, parseRoutine, type Routine } from '@/model/routines/routine'
import { parseRun, parseStoredMessage, type RoutineRun, type RunMessage } from '@/model/routines/run'
import { parseCatalog, type RoutineTemplate } from '@/model/routines/template'
import { parseSkills, type Skill } from '@/model/skills/skill'

const invalid = () => new Error('The gateway sent a response Usual Bot doesn’t understand.')

/** Where a `RoutineList` reads and changes routines: the gateway's cron routes, or the demo. */
export interface RoutineBackend {
  list(): Promise<Routine[]>
  setOn(on: boolean, id: string): Promise<Routine | null>
  create(body: Record<string, unknown>): Promise<Routine | null>
  update(id: string, updates: Record<string, unknown>): Promise<Routine | null>
  delete(id: string): Promise<void>
  /** Runs the routine now and answers when the run ends. */
  trigger(id: string): Promise<Routine | null>
  /** Stops the run going now. Answers whether there was one to stop. */
  cancel(id: string): Promise<boolean>
  /** What the gateway's cron routes take. `null` when that couldn't be read, to ask again later. */
  features(): Promise<RoutineFeatures | null>
  runs(id: string): Promise<RoutineRun[]>
  messages(runId: string): Promise<RunMessage[]>
  /** The fill-in templates New Routine offers. Empty on a gateway without them. */
  templates(): Promise<RoutineTemplate[]>
  /** Has the gateway fill in template `key` with `values` and create the routine. Answers the job. */
  createFromTemplate(key: string, values: Record<string, string>): Promise<unknown>
  /** The Bot's skills, to tell which ones a new routine can't load. */
  skills(): Promise<Skill[]>
  /** The messaging apps a routine's results can go to. */
  deliveryTargets(): Promise<DeliveryTarget[]>
}

/**
 * The gateway's `/api/cron/jobs` routes for one profile. A run can take many minutes, and the
 * trigger route answers only when it ends: our relay and the browser wait for it (no timeout of
 * their own shorter than the gateway's).
 */
export class GatewayRoutines implements RoutineBackend {
  static readonly runLimit = 30

  constructor(
    private readonly profile: string,
    private readonly http: HTTPSource,
    private readonly readFeatures: () => Promise<RoutineFeatures | null> = () => Promise.resolve(null)
  ) {}

  async list() {
    const rows = await this.call<unknown>('/api/cron/jobs')
    if (!Array.isArray(rows)) throw invalid()
    return rows.map(parseRoutine).filter((routine): routine is Routine => routine !== null)
  }

  async setOn(on: boolean, id: string) {
    return parseRoutine(await this.call(`/api/cron/jobs/${escapePart(id)}/${on ? 'resume' : 'pause'}`, 'POST'))
  }

  async create(body: Record<string, unknown>) {
    return parseRoutine(await this.call('/api/cron/jobs', 'POST', body))
  }

  async update(id: string, updates: Record<string, unknown>) {
    return parseRoutine(await this.call(`/api/cron/jobs/${escapePart(id)}`, 'PUT', { updates }))
  }

  async delete(id: string) {
    await this.call(`/api/cron/jobs/${escapePart(id)}`, 'DELETE')
  }

  async trigger(id: string) {
    return parseRoutine(await this.call(`/api/cron/jobs/${escapePart(id)}/trigger`, 'POST'))
  }

  async cancel(id: string) {
    const answer = await this.call<unknown>(`/api/cron/jobs/${escapePart(id)}/cancel`, 'POST')
    return isObject(answer) && typeof answer.cancelled === 'boolean' ? answer.cancelled : true
  }

  features() {
    return this.readFeatures()
  }

  async runs(id: string) {
    const page = await this.call<unknown>(`/api/cron/jobs/${escapePart(id)}/runs`, 'GET', undefined, `&limit=${GatewayRoutines.runLimit}`)
    if (!isObject(page) || !Array.isArray(page.runs)) throw invalid()
    return page.runs.map(parseRun).filter((run): run is RoutineRun => run !== null)
  }

  async messages(runId: string) {
    const page = await this.call<unknown>(`/api/sessions/${escapePart(runId)}/messages`, 'GET', undefined, '&inline_images=false')
    if (!isObject(page) || !Array.isArray(page.messages)) throw invalid()
    return page.messages.map(parseStoredMessage).filter((message): message is RunMessage => message !== null)
  }

  async templates() {
    try {
      return parseCatalog(await this.call('/api/cron/blueprints'))
    } catch (error) {
      // Older than templates.
      if (isStatus(error, 404, 405)) return []
      throw error
    }
  }

  createFromTemplate(key: string, values: Record<string, string>) {
    return this.call<unknown>('/api/cron/blueprints/instantiate', 'POST', { blueprint: key, values })
  }

  async skills() {
    return parseSkills(await this.call('/api/skills'))
  }

  async deliveryTargets() {
    return deliveryApps(await this.call('/api/cron/delivery-targets'))
  }

  private call<T = unknown>(route: string, method = 'GET', body?: unknown, query = ''): Promise<T> {
    return requireHTTP(this.http)<T>(profilePath(route, this.profile, query), { method, body })
  }
}
