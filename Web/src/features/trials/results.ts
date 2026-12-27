/** The trials' record as text, for Copy Results. */
import { measuredWords, type Trial, type TrialRun } from '@/model/watch/trials'

export function duration(ms: number): string {
  const seconds = Math.max(0, Math.round(ms / 1000))
  const minutes = Math.floor(seconds / 60)
  const hours = Math.floor(minutes / 60)
  if (hours > 0) return `${hours} h ${minutes % 60} min`
  return minutes > 0 ? `${minutes} min` : `${seconds} s`
}

export const verdictWords = (run: TrialRun): string => (run.verdict === 'right' ? 'Felt right' : run.verdict === 'wrong' ? 'Felt wrong' : run.ended === null ? 'Running now' : 'Stopped')

/** In the trials' order, each with every time it ran. */
export function resultsText(list: Trial[], runs: TrialRun[], version: string, now = Date.now()): string {
  const parts = list.map((trial) => {
    const its = runs.filter((run) => run.trial === trial.id)
    const heading = `Trial ${trial.number}: ${trial.title}`
    if (its.length === 0) return `${heading}\n${trial.waitsFor ? `Not run. ${trial.waitsFor}` : 'Not run'}`
    const lines = its.map((run) => {
      const day = new Date(run.started).toLocaleString('en-GB', { dateStyle: 'medium', timeStyle: 'short' })
      return [`${verdictWords(run)}, ${day}, for ${duration((run.ended ?? now) - run.started)}`, ...measuredWords(run.measures).map((words) => `- ${words}`), run.note && `Note: ${run.note}`].filter(Boolean).join('\n')
    })
    return [heading, ...lines].join('\n')
  })
  return [`Usual Bot Desktop ${version} trials`, ...parts].join('\n\n')
}
