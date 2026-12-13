/**
 * Port of HermesKit/Stores/AppModel+AskHermes.swift's `hasSecretTool`: whether Bots can ask for
 * keys in a private card, the plugin's `request_secret`, which an older plugin, or none, doesn't
 * have. Taken as there while the app hasn't heard.
 */
import type { PluginStatus } from '@/model/plugin'

export function hasSecretTool(plugin: Pick<PluginStatus, 'phase' | 'needsUpdate'>): boolean {
  switch (plugin.phase) {
    case 'notInstalled':
      return false
    case 'ready':
      return !plugin.needsUpdate
    case 'loading':
    case 'failed':
      return true
  }
}
