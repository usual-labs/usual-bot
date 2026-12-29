/** Settings › Help & About: the version, the guide and licences, and diagnostics kept on this device. */
import { AboutSection } from '@/features/settings/About'
import { DiagnosticsSettings } from '@/features/settings/DiagnosticsSettings'

export function HelpSettings() {
  return (
    <div className="flex flex-col gap-6">
      <AboutSection />
      <DiagnosticsSettings />
    </div>
  )
}
