/** Port of UsualUI/Contacts/CrashReportCard.swift: the chat list's offer after a crash, in Usual Bot Desktop. One card, made once: Settings › General › Diagnostics lists each crash after it. */
import { useEffect, useState } from 'react'
import { Button } from '@/components/ui/button'
import { desktopDiagnostics } from '@/features/settings/desktopDiagnostics'
import { useModel } from '@/model/observable'

export function CrashReportCard() {
  const { state, bridge } = useModel(desktopDiagnostics)
  const offer = state?.offer ?? null
  return offer && bridge ? (
    <Offer
      key={offer.id}
      title={offer.what === 'page' ? 'Usual Bot stopped and opened again' : 'Usual Bot quit unexpectedly'}
      notNow={() => bridge.offered()}
      share={() => {
        bridge.shareCrash(offer.id)
        bridge.offered()
      }}
    />
  ) : null
}

function Offer({ title, notNow, share }: { title: string; notNow: () => void; share: () => void }) {
  // It comes in where a chat's row was: a press already on its way isn't an answer.
  const [ready, setReady] = useState(false)
  useEffect(() => {
    const timer = setTimeout(() => setReady(true), 500)
    return () => clearTimeout(timer)
  }, [])
  return (
    <section aria-label={`${title}. A report is ready.`} className="mb-1.5 flex flex-col gap-1.5 rounded-xl bg-selection px-3 py-2.5">
      <h2 className="text-[13px] font-semibold text-ink">{title}</h2>
      <p className="text-[12px] text-secondary-ink">A report is ready. Nothing leaves this Mac unless you share it.</p>
      <div className="flex justify-end gap-1.5">
        <Button type="button" variant="outline" size="xs" disabled={!ready} onClick={notNow}>
          Not Now
        </Button>
        <Button type="button" size="xs" disabled={!ready} onClick={share}>
          Share Report
        </Button>
      </div>
    </section>
  )
}
