import { useCallback, useEffect, useMemo, useSyncExternalStore } from 'react'
import { artifactsOf } from '@/model/artifacts/Artifacts'
import type { GatewayModel } from '@/model/gateway/GatewayModel'

/**
 * Keeps up with these Bots' artifacts, and draws again when `read`, what's shown of them, changes: not for
 * every change to an artifact's data. `follows`: the gateway says each change as it happens (`BotArtifacts.follow`).
 */
export function useArtifactsOf(gateway: GatewayModel, profiles: readonly string[], read: () => string, follows = false) {
  const key = [...new Set(profiles)].join('\n')
  const bots = useMemo(() => (key === '' ? [] : key.split('\n').map((profile) => artifactsOf(gateway).of(profile))), [gateway, key])
  const subscribe = useCallback(
    (changed: () => void) => {
      const stops = bots.map((bot) => bot.subscribe(changed))
      return () => stops.forEach((stop) => stop())
    },
    [bots]
  )
  useSyncExternalStore(subscribe, read)
  useEffect(() => {
    const stops = bots.map((bot) => (follows ? bot.follow() : bot.watch()))
    return () => stops.forEach((stop) => stop())
  }, [bots, follows])
}
