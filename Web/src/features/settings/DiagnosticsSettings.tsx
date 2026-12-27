/**
 * Port of UsualUI/Settings/DiagnosticsSection.swift for Usual Bot Desktop: Settings › General ›
 * Diagnostics, with what's saved, Export and Delete. Nothing is sent anywhere: Export makes a zip
 * you share yourself.
 */
import { diagnosticsKept } from '@shared/desktop'
import { useEffect, useState } from 'react'
import { Button } from '@/components/ui/button'
import { crashLine, desktopDiagnostics, savedWords } from '@/features/settings/desktopDiagnostics'
import { Confirm } from '@/features/settings/gateway/Confirm'
import { SettingsActions, SettingsNote, SettingsRow, SettingsSection, SettingsToggle, SettingsValue } from '@/features/settings/parts'
import { useModel } from '@/model/observable'

export function DiagnosticsSettings() {
  const { state, bridge } = useModel(desktopDiagnostics)
  const [asks, setAsks] = useState(false)
  const [exporting, setExporting] = useState(false)
  const [failed, setFailed] = useState(false)
  useEffect(() => desktopDiagnostics.refresh(), [])
  if (!state || !bridge) return null
  const exportAll = async () => {
    setExporting(true)
    setFailed(false)
    setFailed(!(await bridge.export().catch(() => false)))
    setExporting(false)
  }
  return (
    <SettingsSection
      title="Diagnostics"
      footer={`Kept for ${diagnosticsKept.days} days, ${diagnosticsKept.bytes / 1_000_000} MB at most. Crash reports are kept ${diagnosticsKept.crashDays} days, ${diagnosticsKept.crashes} at most. Nothing leaves this Mac unless you export it.`}
    >
      <SettingsToggle
        label="Record diagnostics"
        note="Saves timings, counts and what went wrong. Never messages, names or keys."
        checked={state.records}
        onChange={(records) => desktopDiagnostics.change({ records })}
      />
      {(state.bytes > 0 || state.records) && <SettingsValue label="Saved">{savedWords(state.bytes, state.oldest)}</SettingsValue>}
      {state.records && <SettingsNote>When something feels slow, choose Help › Mark a Slow Moment (⇧⌘M).</SettingsNote>}
      <SettingsToggle
        label="Keep crash reports"
        note="Saves a report on this Mac when the app quits unexpectedly. Never messages, names or keys."
        checked={state.keepsCrashes}
        onChange={(keepsCrashes) => desktopDiagnostics.change({ keepsCrashes })}
      />
      {state.crashes.map((crash) => (
        <SettingsRow key={crash.id} label={crashLine(crash.at)}>
          <Button type="button" variant="outline" size="sm" aria-label={`Share ${crashLine(crash.at)}`} onClick={() => bridge.shareCrash(crash.id)}>
            Share
          </Button>
        </SettingsRow>
      ))}
      {(state.bytes > 0 || state.crashes.length > 0) && (
        <SettingsActions>
          <Button type="button" variant="outline" size="sm" disabled={exporting} onClick={() => void exportAll()}>
            {exporting ? 'Exporting' : 'Export'}
          </Button>
          <span className="flex-1" />
          <Button type="button" variant="outline" size="sm" className="text-danger" disabled={exporting} onClick={() => setAsks(true)}>
            Delete
          </Button>
        </SettingsActions>
      )}
      {failed && <SettingsNote role="alert">Couldn’t make the zip. Try again.</SettingsNote>}
      <Confirm open={asks} onOpenChange={setAsks} title="Delete Diagnostics?" message="This can’t be undone." verb="Delete" destructive onConfirm={() => void desktopDiagnostics.deleteAll()} />
    </SettingsSection>
  )
}
