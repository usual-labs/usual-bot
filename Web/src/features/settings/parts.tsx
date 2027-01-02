/**
 * The rows of a SwiftUI grouped `Form` that Settings uses beyond the voice settings' (`Toggle`,
 * `LabeledContent`, `Link`, a plain line of text), built on the same section and row.
 */
import { ExternalLink } from 'lucide-react'
import { type ReactNode, useId } from 'react'
import { Switch } from '@/components/ui/switch'
import { SyncMark } from '@/features/settings/SyncMark'
import { SettingsPicker, SettingsRow, SettingsSection } from '@/features/voice/SettingsParts'
import { cn } from '@/lib/utils'
import { newTab } from '@/lib/desktop'
import type { SyncedId } from '@/model/settings/syncedList'

export { SettingsPicker, SettingsRow, SettingsSection }

/** A switch with its label: `Toggle` in a Form. The label names the switch; a note describes it. */
export function SettingsToggle({ label, checked, onChange, disabled, note, sync }: { label: string; checked: boolean; onChange: (on: boolean) => void; disabled?: boolean; note?: ReactNode; /** It can be the same on all your devices. */ sync?: SyncedId }) {
  const id = useId()
  return (
    <div className={cn('group/sync flex min-h-11 items-center gap-3 px-3.5 py-2 text-[13px] text-ink', disabled && 'opacity-60')}>
      <div className="flex min-w-0 flex-1 flex-col gap-0.5">
        <span className="flex items-center gap-1">
          <span id={id}>{label}</span>
          {sync && <SyncMark id={sync} label={label} />}
        </span>
        {note && (
          <span id={`${id}-note`} className="text-[12px] leading-snug text-secondary-ink">
            {note}
          </span>
        )}
      </div>
      <Switch aria-labelledby={id} checked={checked} onCheckedChange={onChange} disabled={disabled} aria-describedby={note ? `${id}-note` : undefined} />
    </div>
  )
}

/** A label and its value: `LabeledContent`. The value can be selected and copied. */
export function SettingsValue({ label, children }: { label: string; children: ReactNode }) {
  return (
    <SettingsRow label={label}>
      <span className="max-w-[65%] text-right text-secondary-ink select-text [overflow-wrap:anywhere]">{children}</span>
    </SettingsRow>
  )
}

/** A line of words in a section: what's going on, or what went wrong. */
export function SettingsNote({ children, tone = 'secondary', role }: { children: ReactNode; tone?: 'ink' | 'secondary' | 'danger' | 'needsYou'; role?: 'alert' | 'status' | 'note' }) {
  return (
    <p
      role={role}
      className={cn(
        'px-3.5 py-2.5 text-[13px] leading-snug',
        tone === 'ink' && 'text-ink',
        tone === 'secondary' && 'text-secondary-ink',
        tone === 'danger' && 'text-danger',
        tone === 'needsYou' && 'text-needs-you-ink'
      )}
    >
      {children}
    </p>
  )
}

/** A row that opens a page somewhere else: `Link` in a Form. */
export function SettingsLink({ href, children }: { href: string; children: ReactNode }) {
  return (
    <a href={href} target="_blank" rel="noreferrer" className="flex min-h-11 items-center gap-3 px-3.5 py-2 text-[13px] text-ink outline-none hover-fill focus-visible:bg-selection">
      <span className="min-w-0 flex-1">{children}</span>
      <ExternalLink aria-hidden="true" className="size-3.5 text-secondary-ink" />
      <span className="sr-only">({`opens ${newTab}`})</span>
    </a>
  )
}

/** A row with buttons on its own: Send Test, Check Again. */
export function SettingsActions({ children }: { children: ReactNode }) {
  return <div className="flex flex-wrap items-center gap-2 px-3.5 py-2.5">{children}</div>
}
