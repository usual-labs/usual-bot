/** What the app does outside its own window. Yours only: the demo's Bots stay in the app. */
import type { AppModel } from '@/model/AppModel'
import { followLeaving } from './background'
import { startNotifications } from './notifications'
import { followQuickActions } from './quickActions'
import './suggestions'
import { followWidgets } from './widgets'

let settles: Array<() => Promise<void>> = []

export function followOutside(app: AppModel): () => void {
  const icon = followQuickActions(app)
  const widgets = followWidgets(app)
  settles = [icon.settle, widgets.settle]
  const stops = [startNotifications(app), followLeaving(app), icon.stop, widgets.stop]
  return () => {
    settles = []
    stops.forEach((stop) => stop())
  }
}

/** Brings the icon's menu and the widgets up to now, before iOS puts the app to sleep again. */
export async function settleOutside() {
  await Promise.all(settles.map((settle) => settle()))
}
