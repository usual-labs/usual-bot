/**
 * Every Restart Hermes button's question and job: how many replies it stops is read first, as part of
 * the question (`GatewayCheckup.runningForRestart`), and how it goes shows wherever a restart is
 * offered (`checkup.isRestarting`, `restartProblem`).
 */
import { type ReactNode, useState } from 'react'
import { Button } from '@/components/ui/button'
import { Confirm } from '@/features/settings/gateway/Confirm'
import type { GatewayCheckup } from '@/model/checkup/GatewayCheckup'
import { restartConfirmWords } from '@/model/checkup/restartWords'

export function useRestartQuestion(checkup: GatewayCheckup): { ask: () => void; question: ReactNode } {
  const [confirms, setConfirms] = useState(false)
  const [running, setRunning] = useState<number | null>(null)
  const ask = () => {
    void checkup.runningForRestart().then((count) => {
      setRunning(count)
      setConfirms(true)
    })
  }
  const question = <Confirm open={confirms} onOpenChange={setConfirms} title="Restart Hermes?" message={restartConfirmWords(running)} verb="Restart" onConfirm={() => void checkup.restartToFinish()} />
  return { ask, question }
}

export function RestartButton({ checkup }: { checkup: GatewayCheckup }) {
  const { ask, question } = useRestartQuestion(checkup)
  return (
    <>
      <Button type="button" variant="outline" size="sm" disabled={!checkup.isOnline} onClick={ask}>
        Restart
      </Button>
      {question}
    </>
  )
}
