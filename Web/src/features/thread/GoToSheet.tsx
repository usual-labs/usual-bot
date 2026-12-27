/**
 * Port of UsualUI/Thread/ChatRail.swift's `ChatOutlineSheet`: Go To, from a phone's ⋯. Each day of
 * the loaded conversation, and your messages in it; a tap closes it and shows that place.
 */
import { CalendarDays } from 'lucide-react'
import type { ReactNode } from 'react'
import { SheetForm } from '@/features/profile/SheetForm'
import type { ShellUI } from '@/features/shell/ShellContext'
import type { ChatFinder } from '@/features/thread/chatFinder'
import { outlineMarks, outlineSections } from '@/model/chat/chatOutline'

export function askGoTo(shell: ShellUI, finder: ChatFinder) {
  shell.showDialog((close) => <GoToSheet finder={finder} close={close} />)
}

function GoToSheet({ finder, close }: { finder: ChatFinder; close: () => void }) {
  const sections = outlineSections(outlineMarks(finder.items()))
  const go = (item: number) => {
    close()
    finder.go(item)
  }
  return (
    <SheetForm title="Go To" action={{ title: 'Done', perform: close }}>
      {!finder.hasAll() && <p className="m-0 text-[13px] text-secondary-ink">Earlier days aren’t listed: only recent messages are loaded here.</p>}
      {sections.length === 0 && <p className="m-0 text-[14px] text-secondary-ink">Nothing to go to yet.</p>}
      {sections.map((section) => (
        <section key={section.day?.item ?? 'undated'} aria-label={section.day?.title ?? undated} className="flex flex-col gap-1.5">
          <h3 className="m-0 px-1 text-[13px] font-medium text-secondary-ink">{section.day?.title ?? undated}</h3>
          <ul className="m-0 flex list-none flex-col divide-y divide-border overflow-hidden rounded-control border border-border p-0">
            {section.day && (
              <Place onGo={() => go(section.day!.item)}>
                <CalendarDays className="size-4 shrink-0 text-secondary-ink" aria-hidden="true" />
                Start of the day
              </Place>
            )}
            {section.yours.map((mark) => (
              <Place key={mark.item} label={`Your message: ${mark.title}`} onGo={() => go(mark.item)}>
                <span className="line-clamp-2 min-w-0 [overflow-wrap:anywhere]">{mark.title}</span>
              </Place>
            ))}
          </ul>
        </section>
      ))}
    </SheetForm>
  )
}

const undated = 'Your messages'

function Place({ label, onGo, children }: { label?: string; onGo: () => void; children: ReactNode }) {
  return (
    <li>
      <button type="button" aria-label={label} onClick={onGo} className="flex min-h-11 w-full items-center gap-2.5 px-3.5 py-2 text-left text-[14px] text-ink hover:bg-fill">
        {children}
      </button>
    </li>
  )
}
