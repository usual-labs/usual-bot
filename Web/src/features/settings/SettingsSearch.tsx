/**
 * Search in the Mac's Settings: a field above the pages, what it finds in place of the page, and the
 * jump to the section a result is in, which is marked for a moment.
 */
import { Search, X } from 'lucide-react'
import { type RefObject, useCallback, useEffect, useState } from 'react'
import { desktop } from '@/lib/desktop'
import { type SettingsEntry, type SettingsPage, searchSettings, settingsTitles } from '@/model/settings/settingsMap'

export function SettingsSearchField({ value, onChange }: { value: string; onChange: (value: string) => void }) {
  return (
    <div className="flex h-8 items-center gap-1.5 rounded-lg border border-border bg-surface px-2 text-[13px] focus-within:ring-[3px] focus-within:ring-ring/50">
      <Search aria-hidden="true" className="size-3.5 shrink-0 text-secondary-ink" />
      <input
        type="search"
        value={value}
        onChange={(event) => onChange(event.target.value)}
        onKeyDown={(event) => {
          // Esc empties the field first, then closes Settings as everywhere else.
          if (event.key === 'Escape' && value) {
            event.stopPropagation()
            onChange('')
          }
        }}
        placeholder="Search"
        aria-label="Search settings"
        className="min-w-0 flex-1 bg-transparent text-ink outline-none placeholder:text-secondary-ink [&::-webkit-search-cancel-button]:hidden"
      />
      {value && (
        <button type="button" onClick={() => onChange('')} aria-label="Clear search" className="grid size-5 cursor-pointer place-items-center rounded-full text-secondary-ink hover:text-ink">
          <X aria-hidden="true" className="size-3" />
        </button>
      )}
    </div>
  )
}

export function SettingsSearchResults({ query, onOpen }: { query: string; onOpen: (result: SettingsEntry) => void }) {
  const results = searchSettings(query, desktop ? 'mac' : null)
  return (
    <div className="flex flex-col gap-1.5">
      <h2 className="px-1 text-[13px] text-secondary-ink" role="status">
        {results.length ? `${results.length} ${results.length === 1 ? 'setting' : 'settings'}` : `Nothing in Settings matches “${query.trim()}”.`}
      </h2>
      {results.length > 0 && (
        <div className="flex flex-col divide-y divide-border rounded-xl border border-border bg-surface">
          {results.map((result) => (
            <button
              key={`${result.page} ${result.section} ${result.label}`}
              type="button"
              onClick={() => onOpen(result)}
              className="flex min-h-11 cursor-pointer flex-col justify-center gap-0.5 px-3.5 py-2 text-left outline-none first:rounded-t-xl last:rounded-b-xl hover:bg-selection focus-visible:bg-selection"
            >
              <span className="text-[14px] text-ink">{result.label}</span>
              <span className="text-[12px] text-secondary-ink">
                {settingsTitles[result.page]} › {result.section}
              </span>
            </button>
          ))}
        </div>
      )}
    </div>
  )
}

/** Brings a section into sight once its page shows it, for a second or so while the page reads what it shows. */
export function useSectionJump(scroller: RefObject<HTMLElement | null>, page: SettingsPage) {
  const [wanted, setWanted] = useState<{ page: SettingsPage; section: string } | null>(null)
  useEffect(() => {
    if (!wanted || wanted.page !== page) return
    let tries = 0
    let frame = 0
    const look = () => {
      const section = [...(scroller.current?.querySelectorAll<HTMLElement>('[data-settings-section]') ?? [])].find((element) => element.dataset.settingsSection === wanted.section)
      if (section) {
        setWanted(null)
        section.scrollIntoView?.({ block: 'start' })
        section.dataset.found = ''
        setTimeout(() => delete section.dataset.found, 1600)
        section.querySelector<HTMLElement>('button, input, [role=switch], [role=combobox], a')?.focus({ preventScroll: true })
        return
      }
      if (++tries < 60) frame = requestAnimationFrame(look)
      else setWanted(null)
    }
    look()
    return () => cancelAnimationFrame(frame)
  }, [page, scroller, wanted])
  return useCallback((page: SettingsPage, section: string) => setWanted({ page, section }), [])
}
