/**
 * Port of `SuggestionMenu` in UsualUI/Thread/SlashMenu.swift: what matches what you're typing,
 * above the message box. Up and Down move the highlight, Return or Tab picks it, Escape closes the
 * menu; the pointer highlights too. Skills (✦) and commands (⌘) share the menu; the icon tells them
 * apart. It's a listbox the text box owns (`aria-activedescendant`), so focus stays in the box.
 */
import { Command, Sparkles } from 'lucide-react'
import { useEffect, useRef } from 'react'
import { useScrollCue } from '@/lib/scrollCue'
import { useEndOnPartRow } from '@/lib/partRow'
import { AgentAvatar } from '@/components/avatar/AgentAvatar'
import { cn } from '@/lib/utils'
import { type Suggestion, suggestionId } from '@/features/composer/slash'

/** Rows shown whole before the list scrolls; with more, half of the next shows under the fade. */
const visibleRows = 7
const rowHeight = 36

export function suggestionOptionId(listId: string, index: number): string {
  return `${listId}-option-${index}`
}

export function SuggestionMenu({
  id,
  items,
  highlighted,
  highlight,
  pick
}: {
  id: string
  items: Suggestion[]
  highlighted: number
  highlight: (index: number) => void
  pick: (item: Suggestion) => void
}) {
  const list = useRef<HTMLDivElement>(null)
  // Up and Down keep the highlighted row in view.
  useEffect(() => {
    list.current?.querySelector(`#${CSS.escape(suggestionOptionId(id, highlighted))}`)?.scrollIntoView({ block: 'nearest' })
  }, [id, highlighted])
  useScrollCue(list)
  useEndOnPartRow(list, '[role="option"]', (visibleRows + 0.5) * rowHeight + 4)
  const label = items[0]?.kind === 'mention' ? 'Room members' : 'Skills and commands'
  return (
    <div className="scroll-cue-y overflow-hidden rounded-[14px] border border-border bg-floating shadow-float [--cue-bg:var(--floating)]">
      <div
        ref={list}
        id={id}
        role="listbox"
        aria-label={label}
        className="thin-scroll overflow-y-auto p-1"
        // Clicking a row mustn't take focus from the box.
        onMouseDown={(event) => event.preventDefault()}
      >
        {items.map((item, index) => (
          <div
            key={suggestionId(item)}
            id={suggestionOptionId(id, index)}
            role="option"
            aria-selected={index === highlighted}
            className={cn('flex min-h-9 cursor-pointer items-center gap-2.5 rounded-[9px] px-2.5', index === highlighted && 'bg-ink/8')}
            onMouseMove={() => index !== highlighted && highlight(index)}
            onClick={() => pick(item)}
          >
            {item.kind === 'command' ? <CommandRow item={item} /> : <MentionRow item={item} />}
          </div>
        ))}
      </div>
    </div>
  )
}

function CommandRow({ item }: { item: Extract<Suggestion, { kind: 'command' }> }) {
  const { command } = item
  const Icon = command.kind === 'skill' ? Sparkles : Command
  return (
    <>
      <Icon className="size-3.5 shrink-0 text-secondary-ink" aria-hidden="true" />
      <span className="sr-only">{command.kind === 'skill' ? 'Skill' : 'Command'}</span>
      {/* The name stays whole; the description gives way. */}
      <span className="shrink-0 text-[13.5px] font-semibold text-ink">{command.name}</span>
      <span className="min-w-0 truncate text-[13px] text-secondary-ink">{command.description}</span>
    </>
  )
}

function MentionRow({ item }: { item: Extract<Suggestion, { kind: 'mention' }> }) {
  const { mention } = item
  return (
    <>
      {mention.contact && <AgentAvatar contact={mention.contact} size={22} showsStatus={false} />}
      <span className="sr-only">Mention</span>
      <span className="shrink-0 text-[13.5px] font-semibold text-ink">{mention.name}</span>
      <span className="min-w-0 truncate text-[13px] text-secondary-ink">@{mention.id}</span>
    </>
  )
}
