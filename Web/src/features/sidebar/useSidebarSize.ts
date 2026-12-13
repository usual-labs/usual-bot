/**
 * The sidebar's width on a wide page, from UsualUI/RootView.swift (`ContactsSplitView`'s
 * `sidebarWidth`, `measureRoom`, `toggleSidebar`): as wide as you left it, the rail when the window
 * leaves the chat (and an open side panel) too little room, and ⌃⌘S between the two.
 */
import { useCallback, useMemo, useState, useSyncExternalStore } from 'react'
import type { SidebarWidthControl } from '@/features/sidebar/Sidebar'
import { desktopTitleBar } from '@/lib/desktop'
import { fits, fullWidth, isRail, minListWidth, shownWidth, storedWidth, storeWidth, toggledWidth } from '@/features/sidebar/sidebarWidth'

export function useWindowWidth(): number {
  return useSyncExternalStore(
    (listener) => {
      window.addEventListener('resize', listener)
      return () => window.removeEventListener('resize', listener)
    },
    () => window.innerWidth,
    () => 0
  )
}

export function useSidebarSize(panelWidth: number): SidebarWidthControl & { toggle(): void } {
  const windowWidth = useWindowWidth()
  const [stored, setStored] = useState(storedWidth)
  const [dragging, setDragging] = useState<number | null>(null)
  const lights = useSyncExternalStore(desktopTitleBar.subscribe, () => desktopTitleBar.get()?.left ?? 0, () => 0)
  const width = shownWidth(stored, dragging, windowWidth, panelWidth, lights)
  const rail = isRail(width)
  // Expand does something only when the window has room for the list beside the chat.
  const canLeaveRail = fits(windowWidth, fullWidth, panelWidth)

  const settle = useCallback((next: number) => {
    storeWidth(next)
    setStored(next)
  }, [])
  const toggle = useCallback(() => {
    // Expanding a rail the window forced keeps the width you chose.
    settle(rail && stored >= minListWidth ? stored : toggledWidth(rail))
  }, [rail, stored, settle])

  return useMemo(
    () => ({ width, isRail: rail, canLeaveRail: rail && canLeaveRail, isDragging: dragging !== null, drag: setDragging, settle, toggle }),
    [width, rail, canLeaveRail, dragging, settle, toggle]
  )
}
