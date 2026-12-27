/** Port of UsualUI/QuickMessage/WaitingOnYou.swift, in the ⌥Space panel: what waits on you, answered there or in its chat. */
import { Button } from '@/components/ui/button'
import type { DesktopWaitingAnswer, DesktopWaitingRow } from '@shared/desktopTrials'

export function WaitingRows({ rows, isOnline, open, answer }: { rows: DesktopWaitingRow[]; isOnline: boolean; open: (path: string) => void; answer: (answer: DesktopWaitingAnswer) => void }) {
  return (
    <section aria-label="Waiting on you" className="flex flex-col gap-2 border-t border-border px-4 pt-3 pb-3.5">
      <h2 className="pl-1.5 text-[12.5px] font-semibold text-secondary-ink">Waiting on you</h2>
      <ul className="thin-scroll flex max-h-[240px] flex-col gap-2 overflow-y-auto">
        {rows.map((row) => (
          <li key={row.id} className="flex items-center gap-3 rounded-2xl bg-selection/60 py-2.5 pr-2.5 pl-3">
            <div className="flex min-w-0 flex-1 flex-col">
              <span className="text-[13.5px] text-ink">{row.title}</span>
              {row.detail && <span className={row.action === 'approve' ? 'truncate font-mono text-[12.5px] text-secondary-ink' : 'truncate text-[12.5px] text-secondary-ink'}>{row.detail}</span>}
            </div>
            {/* Offline, an answer couldn't reach the Bot, so only Open works. */}
            {row.action === 'approve' ? (
              <>
                <RowButton outline disabled={!isOnline} onClick={() => answer({ id: row.id, choice: 'deny' })} about={`Skips it. ${row.name} is told and carries on.`}>
                  Don’t Allow
                </RowButton>
                <RowButton disabled={!isOnline} onClick={() => answer({ id: row.id, choice: 'once' })} about="This time only.">
                  Allow Once
                </RowButton>
              </>
            ) : (
              <>
                <RowButton outline={row.action === 'retry'} onClick={() => open(row.path)}>
                  Open
                </RowButton>
                {row.action === 'retry' && (
                  <RowButton disabled={!isOnline} onClick={() => answer({ id: row.id, choice: 'retry' })}>
                    Try Again
                  </RowButton>
                )}
              </>
            )}
          </li>
        ))}
      </ul>
    </section>
  )
}

function RowButton({ outline = false, about, children, ...props }: { outline?: boolean; about?: string; disabled?: boolean; onClick: () => void; children: string }) {
  return (
    <Button type="button" size="sm" variant={outline ? 'outline' : 'default'} className="rounded-full px-3.5" aria-description={about} {...props}>
      {children}
    </Button>
  )
}
