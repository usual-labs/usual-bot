/**
 * The grouped-form parts of SwiftUI's `Form` › `Section` with a header and footer and a `Picker`
 * row, as Settings › Voice and Settings › Browser use them. A picker row is a label and a menu; the
 * menu's empty choice ("Automatic") has a value of its own, as Radix's select can't hold `""`.
 */
import { type ReactNode, useId } from 'react'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { SyncMark } from '@/features/settings/SyncMark'
import { cn } from '@/lib/utils'
import type { SyncedId } from '@/model/settings/syncedList'

export function SettingsSection({ title, heading = title, footer, children }: { title: string; /** What's shown over it, when that isn't its name alone. */ heading?: string; footer?: ReactNode; children: ReactNode }) {
  const id = useId()
  return (
    // `data-settings-section` is what Settings' search jumps to (`settingsMap.ts` names sections by title).
    <section aria-labelledby={id} data-settings-section={title} className="settings-section flex scroll-mt-14 flex-col gap-1.5">
      <h3 id={id} className="px-1 text-[13px] font-normal text-secondary-ink">
        {heading}
      </h3>
      <div className="flex flex-col divide-y divide-border rounded-xl border border-border bg-surface">{children}</div>
      {footer && <div className="px-1 text-[12px] leading-snug text-secondary-ink">{footer}</div>}
    </section>
  )
}

export function SettingsRow({ label, children, className }: { label: ReactNode; children?: ReactNode; className?: string }) {
  return (
    <div className={cn('flex min-h-11 items-center gap-3 px-3.5 py-2 text-[13px] text-ink', className)}>
      <span className="min-w-0 flex-1">{label}</span>
      {children}
    </div>
  )
}

const none = '__automatic__'

export interface PickerChoice {
  value: string
  label: string
  /** Shown, and can't be chosen now. */
  disabled?: boolean
}

/** A row with a menu. `value` `""` is the first choice when that one's value is `""`. */
export function SettingsPicker({
  label,
  value,
  choices,
  onChange,
  disabled,
  note,
  sync
}: {
  label: string
  value: string
  choices: PickerChoice[]
  onChange: (value: string) => void
  disabled?: boolean
  /** A line under the label, for what the choice changes. */
  note?: ReactNode
  /** It can be the same on all your devices. */
  sync?: SyncedId
}) {
  const id = useId()
  const shown = choices.some((choice) => choice.value === value) ? value : (choices[0]?.value ?? '')
  return (
    <SettingsRow
      className="group/sync"
      label={
        <span className="flex flex-col gap-0.5">
          <span className="flex items-center gap-1">
            <label id={id}>{label}</label>
            {sync && <SyncMark id={sync} label={label} />}
          </span>
          {note && (
            <span id={`${id}-note`} className="text-[12px] leading-snug text-secondary-ink">
              {note}
            </span>
          )}
        </span>
      }
    >
      <Select value={shown || none} onValueChange={(next) => onChange(next === none ? '' : next)} disabled={disabled}>
        <SelectTrigger size="sm" aria-labelledby={id} aria-describedby={note ? `${id}-note` : undefined} className="max-w-[60%] border-none bg-transparent shadow-none">
          <SelectValue />
        </SelectTrigger>
        <SelectContent align="end">
          {choices.map((choice) => (
            <SelectItem key={choice.value || none} value={choice.value || none} disabled={choice.disabled}>
              {choice.label}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </SettingsRow>
  )
}
