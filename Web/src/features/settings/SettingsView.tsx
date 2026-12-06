/**
 * Placeholder for the port of UsualUI/Settings/SettingsView.swift. The shell shows it at
 * `/settings/:tab` in a window-sized card over the app (the whole page on a phone), with a close
 * button and Esc already handled. Read the tab with `useShellRoute()` (`kind: 'settings'`, `tab`),
 * switch tabs with `useShellNavigation().openSettings(tab)`. The shell links to the tabs `general`,
 * `connection` (the phone's link pill and gear) and `plugins` (the sidebar's puzzle piece).
 */
import { ComingSoon } from '@/components/ComingSoon'

export function SettingsView() {
  return <ComingSoon title="Settings">General, Notifications, Voice, Connection and Usage are coming soon to Usual Bot for the web.</ComingSoon>
}
