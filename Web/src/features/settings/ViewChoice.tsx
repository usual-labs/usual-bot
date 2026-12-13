/**
 * Port of UsualUI/Settings/ViewChoice.swift: Simple or Advanced, as two rows with a tick, in
 * Settings › General and in "You're in". One choice someone can make without knowing the parts.
 */
import { Check } from 'lucide-react'
import { useChatPreferences } from '@/features/settings/chatPreferences'

const views = [
  { advanced: false, title: 'Simple', detail: 'What your Bots say, and what they need from you.' },
  { advanced: true, title: 'Advanced', detail: 'Also commands, tool steps, branches, models and tokens.' }
]

export function ViewChoice() {
  const preferences = useChatPreferences()
  return (
    <div role="radiogroup" aria-label="View" className="flex flex-col">
      {views.map((view) => {
        const chosen = preferences.advancedView === view.advanced
        return (
          <button
            key={view.title}
            type="button"
            role="radio"
            aria-checked={chosen}
            onClick={() => preferences.set('advancedView', view.advanced)}
            className="flex min-h-11 cursor-pointer items-center gap-2.5 px-3.5 py-2 text-left outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50 [&+&]:border-t [&+&]:border-border"
          >
            <span className="flex min-w-0 flex-1 flex-col gap-0.5">
              <span className="text-[14px] text-ink">{view.title}</span>
              <span className="text-[12px] leading-snug text-secondary-ink">{view.detail}</span>
            </span>
            <Check className={chosen ? 'size-4 text-new-line' : 'invisible size-4'} aria-hidden="true" />
          </button>
        )
      })}
    </div>
  )
}
