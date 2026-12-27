/**
 * Sheets anything in the app can ask for: Ask Hermes, Bring Over and Report a Problem. The shared
 * logic asks (`askHermes(…)`), as on the web, where one part of the page listens; here this does.
 */
import { type ReactNode, useEffect } from 'react'
import { askHermesRequests } from '@/features/askHermes/askHermes'
import { bringOverRequests } from '@/features/bringOver/BringOverFlow'
import { reportRequests } from '@/features/report/reportRequests'
import type { Observable } from '@/model/observable'
import { openSheet, type Page } from '../kit/pages'
import { navigation } from '../navigation'
import { askHermesPage } from './AskHermes'
import { bringOverPage } from './BringOver'
import { reportPage } from './ReportProblem'

interface Requests<T> extends Observable {
  shown: T
  close(): void
}

function Held({ opened, closed, children }: { opened: () => void; closed: () => void; children: ReactNode }) {
  useEffect(() => {
    opened()
    return closed
    // Once: both are the request's own.
  }, [])
  return children
}

/** `requests.shown` as a sheet. Closing either closes the other. */
function follow<T>(requests: Requests<T>, page: (shown: NonNullable<T>) => Page) {
  let now: { shown: T; close: (() => void) | null } | null = null
  requests.subscribe(() => {
    const { shown } = requests
    if (now && shown === now.shown) return
    const before = now
    now = null
    before?.close?.()
    if (!shown) return
    // No screens to show it over: it isn't kept for later, when nobody waits for it.
    if (!navigation.isReady()) return requests.close()
    const mine = { shown, close: null as (() => void) | null }
    now = mine
    const { render, ...rest } = page(shown)
    const closed = () => {
      if (now !== mine) return
      now = null
      requests.close()
    }
    openSheet({
      ...rest,
      render: (close) => (
        <Held opened={() => (mine.close = close)} closed={closed}>
          {render(close)}
        </Held>
      )
    })
  })
}

follow(askHermesRequests, askHermesPage)
follow(bringOverRequests, bringOverPage)
follow(reportRequests, reportPage)
