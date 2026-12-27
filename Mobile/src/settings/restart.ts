/** Restart Hermes, wherever it's offered: how many replies it stops is part of the question. How it goes is the checkup's (`isRestarting`, `restartProblem`). */
import type { GatewayCheckup } from '@/model/checkup/GatewayCheckup'
import { restartConfirmWords } from '@/model/checkup/restartWords'
import { stopwatch, watch } from '@/model/watch/watch'
import { confirm } from '../kit/dialogs'

export async function askToRestart(checkup: GatewayCheckup) {
  const running = await checkup.runningForRestart()
  if (!(await confirm({ title: 'Restart Hermes?', message: restartConfirmWords(running), action: 'Restart' }))) return
  const ms = stopwatch()
  watch('hermes.restart', { running })
  await checkup.restartToFinish()
  watch('hermes.restart_end', { ms: ms(), ok: checkup.restartProblem === null })
}
