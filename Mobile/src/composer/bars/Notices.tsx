/** The strips a chat and a room both have: the gateway out of reach, and a subscription near its limit. */
import { useEffect } from 'react'
import { connectionNoticeText } from '@/features/composer/ConnectionNotice'
import { dismissLimit, usePlanLimitShown } from '@/features/usage/dismissedLimits'
import type { Contact } from '@/model/contact'
import type { GatewayModel } from '@/model/gateway/GatewayModel'
import { useModel } from '@/model/observable'
import { profileFeatures } from '@/model/profile/ProfileFeatures'
import { isUsedUp, type PlanLimitWarning, roomWarningText } from '@/model/usage/planLimit'
import { Bar, BarAction, BarIcon } from './Bar'

/** Once it's been out of reach a while (`useConnectionNoticed`). */
export function ConnectionBar({ gateway, subject, asOf }: { gateway: GatewayModel; subject: string; asOf: number | null }) {
  const { linkState } = gateway
  const words = connectionNoticeText(linkState, subject, asOf)
  return (
    <Bar lead={{ symbol: linkState.hasNetwork ? 'wifi.exclamationmark' : 'wifi.slash', tone: 'needsYou' }} words={linkState.problem ? `${words} ${linkState.problem}` : words} lines={5}>
      {linkState.hasNetwork && <BarAction title="Retry" hint="Tries your gateway again now" onPress={() => gateway.reconnect()} />}
    </Bar>
  )
}

/** Near a limit it can be hidden until the next band; past one it stays, as no reply comes until then. */
export function PlanLimitBar({ warning, words, switchModel }: { warning: PlanLimitWarning; words: string; /** In a chat with a model to switch. */ switchModel?: () => void }) {
  const isUp = isUsedUp(warning.limit)
  return (
    <Bar lead={{ symbol: isUp ? 'exclamationmark.octagon' : 'exclamationmark.triangle', tone: isUp ? 'danger' : 'needsYou' }} words={words} onPress={switchModel}>
      {switchModel && <BarAction title="Switch Model" hint="Shows the models you can switch this chat to" onPress={switchModel} />}
      {!isUp && <BarIcon symbol="xmark" label="Hide this warning" onPress={() => dismissLimit(warning.dismissKey)} />}
    </Bar>
  )
}

/** A room's: the fullest limit any member is near, naming those it stops. */
export function useRoomLimit(gateway: GatewayModel, members: Contact[], isWorking: boolean) {
  const limits = useModel(profileFeatures(gateway).planLimits)
  const isOnline = gateway.linkState.isOnline
  const who = members.map((member) => member.id).join('\n')
  useEffect(() => {
    // Replies use up some of it: again once they end.
    if (isOnline && !isWorking) void limits.refresh(members)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [limits, isOnline, who, isWorking])
  const found = limits.warning(members)
  const shows = usePlanLimitShown(found?.warning ?? null)
  if (!found || !shows) return null
  return { warning: found.warning, words: roomWarningText(found.warning, found.members.map((member) => member.name)) }
}
