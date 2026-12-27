/**
 * What getting started and its gateway features put over the page, mounted once. Over everything,
 * the connect screen too: Report a Problem (an error there has its code) and a setup code's
 * question; and the page's trace for reports starts with it. Over the app: You're In, the first
 * Bot, and Bring Over after "I'm moving from another bot" signed in.
 */
import { lazy, Suspense, useEffect } from 'react'
import { openBringOver } from '@/features/bringOver/BringOverFlow'
import { FirstBotHost } from '@/features/connect/FirstBot'
import { SetupConfirmationHost } from '@/features/connect/SetupConfirmation'
import { YoureInHost } from '@/features/connect/YoureInDialog'
import { ReportProblemHost } from '@/features/report/ReportProblemDialog'
import { useSetupLinks } from '@/features/shell/appLinks'
import { desktopTrials } from '@/lib/desktop'
import { firstRun } from '@/model/firstRun'
import { useModel } from '@/model/observable'
import { traceApp } from '@/model/report/trace'
import { useActiveGateway, useApp } from '@/model/react'

/** Usual Bot Desktop's trials: a browser never loads them. */
const DesktopHosts = desktopTrials ? lazy(() => import('@/features/trials/DesktopHosts')) : null

export function PageStartHosts() {
  const app = useApp()
  useSetupLinks()
  useEffect(() => traceApp(app), [app])
  // Made now, so a sign-in on the connect screen finds it listening.
  firstRun(app)
  return (
    <>
      <ReportProblemHost />
      <SetupConfirmationHost />
      {DesktopHosts && (
        <Suspense>
          <DesktopHosts />
        </Suspense>
      )}
    </>
  )
}

export function ShellStartHosts() {
  const app = useApp()
  const run = useModel(firstRun(app))
  const gateway = useActiveGateway()
  const bringsOver = run.requestedBringOver && gateway !== null && !app.showsConnect
  useEffect(() => {
    if (!bringsOver) return
    run.tookBringOver()
    openBringOver()
  }, [bringsOver, run])
  return (
    <>
      <YoureInHost />
      <FirstBotHost />
    </>
  )
}
