/** Port of HermesKit/Routines/RoutineList.swift. */
import { ApiFailure } from '@/api'
import { describeError, isTimeout } from '@/gateway/errors'
import { Observable } from '@/model/observable'
import { Disconnected, gatewayReason, isStatus } from '@/model/profile/http'
import type { RoutineBackend } from '@/model/routines/backend'
import { createBody, draftUpdates, parseRoutine, type Routine, type RoutineDelivery, type RoutineDraft } from '@/model/routines/routine'
import type { RoutineRun, RunMessage } from '@/model/routines/run'
import { filledValues, missingSkills, type MissingSkill, type RoutineTemplate, type TemplateRoutine } from '@/model/routines/template'

export type RoutinePhase = 'loading' | 'ready' | 'failed'

/** Whether New Routine can offer templates yet. `unavailable`: none to offer (an older gateway, or it couldn't be reached), so New Routine is a blank form. */
export type TemplatePhase = 'loading' | 'ready' | 'unavailable'

/** How the last Run Now went, shown on that routine until the next one. */
export interface RunOutcome {
  succeeded: boolean
  message: string
}

/** One Bot's routines, loaded from the gateway's cron routes and changed there. */
export class RoutineList extends Observable {
  /** The Hermes profile the routines belong to. */
  readonly profile: string
  routines: Routine[] = []
  phase: RoutinePhase = 'loading'
  failure: string | null = null
  /** The last switch that didn't go through, shown under the list. */
  problem: string | null = null
  /** Routines Run Now is waiting on. The gateway answers only when the run ends. */
  running = new Set<string>()
  outcomes = new Map<string, RunOutcome>()
  /** The fill-in templates New Routine offers, once loaded. */
  templates: RoutineTemplate[] = []
  templatePhase: TemplatePhase = 'loading'
  /** Told when a run starts and ends here, so the sidebar can show the Bot working sooner. */
  onRunsChanged: (() => void) | null = null

  private refreshing = false
  private loadingTemplates = false
  /** The gateway answered about templates, even with none: no need to ask again. */
  private templatesSettled = false

  constructor(
    profile: string,
    private readonly backend: RoutineBackend
  ) {
    super()
    this.profile = profile
  }

  routine(id: string): Routine | null {
    return this.routines.find((routine) => routine.id === id) ?? null
  }

  /** Reloads the list. Keeps showing the old one if the reload fails. */
  async refresh() {
    if (this.refreshing) return
    this.refreshing = true
    try {
      const loaded = await this.backend.list()
      // Reloaded as the page opens and every 30 seconds: an unchanged list mustn't redraw.
      if (JSON.stringify(loaded) !== JSON.stringify(this.routines)) this.routines = loaded
      this.phase = 'ready'
      this.failure = null
    } catch (error) {
      // Not signed in yet: nothing to say until there's a gateway to ask.
      if (!(error instanceof Disconnected) && this.phase !== 'ready') {
        this.phase = 'failed'
        this.failure = describeError(error)
      }
    } finally {
      this.refreshing = false
      this.changed()
    }
  }

  /** Pauses or resumes a routine. The switch moves at once and moves back if the gateway refuses. */
  setOn(on: boolean, routine: Routine) {
    if (!this.routine(routine.id)) return
    this.problem = null
    this.replace({ ...routine, isOn: on, nextRun: on ? routine.nextRun : undefined })
    this.backend.setOn(on, routine.id).then(
      (updated) => {
        if (updated) this.replace(updated)
      },
      (error: unknown) => {
        if (this.routine(routine.id)) this.replace(routine)
        this.problem = `${on ? 'Couldn’t turn on' : 'Couldn’t pause'} “${routine.name}”: ${gatewayReason(error)}`
        this.changed()
      }
    )
  }

  /** Creates a routine. Throws with the gateway's reason, such as a schedule it can't read. */
  async create(draft: RoutineDraft): Promise<Routine | null> {
    const created = await this.backend.create(createBody(draft, this.profile))
    if (created) {
      this.routines = [...this.routines, created]
      this.changed()
    }
    await this.refresh()
    return created ? (this.routine(created.id) ?? created) : null
  }

  /** Loads the templates once. A gateway without them settles on none; one that can't be reached is asked again on the next call. */
  async loadTemplates() {
    if (this.loadingTemplates || this.templatesSettled) return
    this.loadingTemplates = true
    try {
      this.templates = await this.backend.templates()
      this.templatePhase = this.templates.length === 0 ? 'unavailable' : 'ready'
      this.templatesSettled = true
    } catch {
      this.templatePhase = 'unavailable'
    } finally {
      this.loadingTemplates = false
      this.changed()
    }
  }

  /**
   * Creates a routine from `template`: Hermes fills in its prompt and schedule from `values` and adds
   * the skills it uses. Says which of those skills the Bot can't load, so the form can tell the user
   * now rather than leave the first run without them.
   */
  async createFromTemplate(template: RoutineTemplate, values: Record<string, string>, delivery: RoutineDelivery): Promise<TemplateRoutine> {
    const job = await this.backend.createFromTemplate(template.key, filledValues(template, values, delivery, this.profile))
    const created = parseRoutine(job)
    if (!created) throw new Error('The gateway sent a response Usual Bot doesn’t understand.')
    this.routines = [...this.routines, created]
    this.changed()
    let missing: MissingSkill[] = []
    // Against no skills, every skill it uses is missing: ask for the Bot's only if it uses any.
    if (missingSkills(job, []).length > 0) {
      const installed = await this.backend.skills().catch(() => null)
      if (installed) missing = missingSkills(job, installed)
    }
    await this.refresh()
    return { routine: this.routine(created.id) ?? created, missingSkills: missing }
  }

  /** Saves what changed in `draft`. Nothing changed sends nothing. */
  async save(draft: RoutineDraft, routine: Routine): Promise<Routine> {
    const updates = draftUpdates(draft, routine, this.profile)
    if (Object.keys(updates).length === 0) return routine
    const updated = await this.backend.update(routine.id, updates)
    if (updated) this.replace(updated)
    return updated ?? routine
  }

  async delete(routine: Routine) {
    await this.backend.delete(routine.id)
    this.routines = this.routines.filter((item) => item.id !== routine.id)
    this.outcomes.delete(routine.id)
    this.changed()
  }

  /**
   * Runs a routine now, in the background: `running` holds it until the gateway answers, which can
   * take minutes, and `outcomes` then says how it went.
   */
  runNow(routine: Routine) {
    if (this.running.has(routine.id)) return
    this.running.add(routine.id)
    this.outcomes.delete(routine.id)
    this.changed()
    this.onRunsChanged?.()
    void this.backend
      .trigger(routine.id)
      .then(
        async (after) => {
          if (after) this.replace(after)
          this.outcomes.set(routine.id, outcomeOf(after ?? routine))
          await this.refresh()
        },
        (error: unknown) => this.outcomes.set(routine.id, failedRun(error))
      )
      .finally(() => {
        this.running.delete(routine.id)
        this.changed()
        this.onRunsChanged?.()
      })
  }

  /** The routine's latest runs, newest first. */
  runs(routine: Routine): Promise<RoutineRun[]> {
    return this.backend.runs(routine.id)
  }

  /** What a Bot's run said. Script-only runs have only their preview. */
  transcript(run: RoutineRun): Promise<RunMessage[]> {
    return this.backend.messages(run.id)
  }

  /** Reads the list again, and throws when it can't: pausing a Bot mustn't save routines as on from an old list. */
  async reload() {
    const loaded = await this.backend.list()
    this.routines = loaded
    this.phase = 'ready'
    this.failure = null
    this.changed()
  }

  /**
   * Turns `ids` on or off, one at a time, for pausing and resuming a Bot. One already so, finished
   * or gone is left alone. Answers why each that didn't change didn't.
   */
  async switchRoutines(ids: string[], on: boolean, goOn: () => boolean = () => true): Promise<Map<string, string>> {
    const failed = new Map<string, string>()
    for (const id of ids) {
      if (!goOn()) {
        failed.set(id, 'You left this gateway.')
        continue
      }
      const routine = this.routine(id)
      if (!routine || routine.isOn === on || routine.isFinished) continue
      try {
        const updated = await this.backend.setOn(on, id)
        if (this.routine(id)) this.replace(updated ?? { ...routine, isOn: on, nextRun: on ? routine.nextRun : undefined })
      } catch (error) {
        if (isStatus(error, 404)) {
          this.routines = this.routines.filter((item) => item.id !== id)
          this.changed()
        } else failed.set(id, gatewayReason(error))
      }
    }
    return failed
  }

  /** The demo, and tests: a list already showing `routines`. */
  showDemo(routines: Routine[]) {
    this.routines = routines
    this.phase = 'ready'
    this.changed()
  }

  private replace(routine: Routine) {
    this.routines = this.routines.map((item) => (item.id === routine.id ? routine : item))
    this.changed()
  }
}

function outcomeOf(routine: Routine): RunOutcome {
  if (routine.lastRunFailed) return { succeeded: false, message: routine.lastError ? `It failed: ${routine.lastError}` : 'It failed.' }
  return { succeeded: true, message: 'Finished. The result is in Past Runs.' }
}

function failedRun(error: unknown): RunOutcome {
  if (isStatus(error, 409)) return { succeeded: false, message: 'It’s already running. Check Past Runs soon.' }
  const lostTouch =
    isTimeout(error) || isStatus(error, 502, 504) || (error instanceof ApiFailure && (error.status === 0 || error.code === 'unreachable'))
  if (lostTouch) return { succeeded: false, message: 'Lost touch with the gateway while it ran. It may still be going: check Past Runs.' }
  return { succeeded: false, message: `Couldn’t run it: ${gatewayReason(error)}` }
}
