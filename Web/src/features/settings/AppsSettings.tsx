/** Settings › Connect Apps: the plugins on the gateway, and how a Bot's browser shows here. */
import { BrowserSettings } from '@/features/screen/BrowserSettings'
import { PluginsSettings } from '@/features/settings/PluginsSettings'

export function AppsSettings() {
  return (
    <div className="flex flex-col gap-6">
      <PluginsSettings />
      <BrowserSettings />
    </div>
  )
}
