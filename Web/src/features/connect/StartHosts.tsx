/**
 * What getting started and its gateway features put over the page, mounted once. Over everything,
 * the connect screen too: Report a Problem (an error there has its code); and the page's trace for
 * reports starts with it.
 */
import { useEffect } from 'react'
import { ReportProblemHost } from '@/features/report/ReportProblemDialog'
import { traceApp } from '@/model/report/trace'
import { useApp } from '@/model/react'

export function PageStartHosts() {
  const app = useApp()
  useEffect(() => traceApp(app), [app])
  return <ReportProblemHost />
}
