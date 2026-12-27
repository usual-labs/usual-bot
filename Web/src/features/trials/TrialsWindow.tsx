/**
 * Usual Bot Desktop's Trials window: what to try, what's measured while you do, and whether it felt
 * right. The main window keeps the record (mainDesk.ts), so closing this one stops nothing.
 */
import { useEffect, useState } from 'react'
import { announce } from '@/components/announce'
import { Button } from '@/components/ui/button'
import { copyText } from '@/features/shell/chatLinks'
import { resultsText } from '@/features/trials/results'
import { RunningTrial } from '@/features/trials/RunningTrial'
import { TrialRow } from '@/features/trials/TrialRow'
import { useDesk } from '@/features/trials/useDesk'
import { macTrials } from '@/model/watch/macTrials'
import type { DesktopTrials } from '@shared/desktopTrials'

export function TrialsWindow({ bridge }: { bridge: DesktopTrials }) {
  const { runs, say } = useDesk()
  const [copied, setCopied] = useState(false)
  useEffect(() => {
    document.title = 'Trials'
  }, [])
  const running = runs?.find((run) => run.ended === null) ?? null
  const trial = running && macTrials.find((candidate) => candidate.id === running.trial)

  const copy = async () => {
    const done = await copyText(resultsText(macTrials, runs ?? [], typeof __APP_VERSION__ === 'string' ? __APP_VERSION__ : ''))
    announce(done ? 'Results copied' : 'Couldn’t copy the results')
    setCopied(done)
    setTimeout(() => setCopied(false), 2_000)
  }

  return (
    <div className="flex h-full flex-col">
      {/* Narrow, the page starts below the traffic lights; wide, the header starts right of them. */}
      <header className="desktop-drag desktop-lights-row px-5 pb-3 min-[700px]:pt-3">
        <h1 className="text-[17px] font-semibold text-ink">Trials</h1>
        <p className="mt-0.5 text-[13px] text-secondary-ink">Things to try in this version of Usual Bot. While one runs, the app measures itself. Nothing leaves this Mac.</p>
      </header>
      <main className="thin-scroll flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto px-5 pb-5">
        {runs === null && (
          <p role="status" className="text-[13px] text-secondary-ink">
            Waiting for Usual Bot’s main window…
          </p>
        )}
        {running && trial && <RunningTrial key={running.key} trial={trial} run={running} mark={() => say({ to: 'main', do: 'mark' })} end={(verdict, note) => say({ to: 'main', do: 'endTrial', verdict, note })} />}
        <ul className="flex flex-col gap-3" aria-label="Trials">
          {macTrials.map((candidate) => (
            <TrialRow
              key={candidate.id}
              bridge={bridge}
              trial={candidate}
              last={runs?.findLast((run) => run.trial === candidate.id && run.ended !== null) ?? null}
              isRunning={running?.trial === candidate.id}
              start={runs === null || running ? null : () => say({ to: 'main', do: 'startTrial', trial: candidate.id })}
            />
          ))}
        </ul>
      </main>
      <footer className="flex flex-wrap items-center gap-2 border-t border-border px-5 py-3">
        <Button variant="outline" size="sm" onClick={() => bridge.showLog()}>
          Show Log in Finder
        </Button>
        <Button variant="outline" size="sm" disabled={!runs?.length} onClick={() => void copy()}>
          {copied ? 'Copied' : 'Copy Results'}
        </Button>
      </footer>
    </div>
  )
}
