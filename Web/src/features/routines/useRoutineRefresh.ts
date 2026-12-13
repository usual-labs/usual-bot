/**
 * Port of UsualUI/Profile/RoutinesView.swift's `RoutineRefresh`: keeps routine lists fresh while a
 * page shows them. Next-run times move on, and jobs change from chat or another device: every 30
 * seconds, and every 5 while a run is going, to see it end.
 */
import { useEffect } from 'react'
import type { RoutineList } from '@/model/routines/RoutineList'

/** `templates`: also load New Routine's templates, for a page that offers it. */
export function useRoutineRefresh(lists: RoutineList[], online: boolean, templates = true) {
  // The lists by identity: a new array of the same lists mustn't restart the loop.
  const key = lists.map((list) => list.profile).join('\n')
  useEffect(() => {
    if (!online) return
    let stopped = false
    let timer: ReturnType<typeof setTimeout> | undefined
    const load = async () => {
      // One after another, as on the Mac: a page of every Bot's routines asks each in turn.
      for (const list of lists) {
        if (stopped) return
        await list.refresh()
        // Ready before New Routine opens, so a gateway without templates goes straight to the blank form.
        if (!stopped && templates && list.phase === 'ready') await list.loadTemplates()
      }
      if (stopped) return
      const busy = lists.some((list) => list.routines.some((routine) => list.isRunning(routine)))
      timer = setTimeout(() => void load(), busy ? 5_000 : 30_000)
    }
    void load()
    return () => {
      stopped = true
      clearTimeout(timer)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `key` names the lists
  }, [key, online, templates])
}
