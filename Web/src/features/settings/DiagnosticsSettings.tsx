/**
 * Settings › General › Diagnostics, with what's saved, Export and Delete. Nothing is sent anywhere: Export
 * makes a zip you share yourself.
 */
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
      footer="Never includes messages, names or keys. Stays on this Mac until you share it."
    >
      <SettingsToggle
        label="Record diagnostics"
        checked={state.records}
        onChange={(records) => desktopDiagnostics.change({ records })}
      />
      {(state.bytes > 0 || state.records) && <SettingsValue label="Saved">{savedWords(state.bytes, state.oldest)}</SettingsValue>}
      {state.records && <SettingsNote>Something slow? Choose Help › Mark a Slow Moment (⇧⌘M).</SettingsNote>}
      <SettingsToggle
        label="Keep crash reports"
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
