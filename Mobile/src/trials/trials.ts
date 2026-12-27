/** The trials as this phone runs them, and what came of them, kept in `Documents/trials.json`, where a Mac can read it. */
import { File, Paths } from 'expo-file-system'
import { type TrialRun, Trials } from '@/model/watch/trials'
import { phoneTrials } from './list'

const file = new File(Paths.document, 'trials.json')

export const trials = new Trials(phoneTrials, {
  read() {
    try {
      return file.exists ? (JSON.parse(file.textSync()) as TrialRun[]) : []
    } catch {
      return []
    }
  },
  write(runs) {
    file.write(JSON.stringify(runs, null, 1))
  }
})
