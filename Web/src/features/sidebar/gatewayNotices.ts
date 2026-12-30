/**
 * What's wrong with the whole gateway, for the cards by the chat list when nothing goes above the message
 * box (Settings › Labs): it can't be reached, or a subscription its Bots share is near its limit. Draws nothing.
 */
import { useEffect } from 'react'
import { errorWords } from '@/gateway/errors'
import type { LinkState } from '@/gateway/linkStatus'
import { useShownLimits } from '@/features/usage/dismissedLimits'
import type { GatewayModel } from '@/model/gateway/GatewayModel'
import { useModel } from '@/model/observable'
import { profileFeatures } from '@/model/profile/ProfileFeatures'
import type { RoomPlanWarning } from '@/model/usage/PlanLimitOverview'

export function connectionCardWords(state: Pick<LinkState, 'hasNetwork' | 'problem'>): { title: string; detail: string } {
  const asLoaded = 'Chats are as last loaded.'
  if (!state.hasNetwork) return { title: 'No network', detail: asLoaded }
  // It says so itself, and what to do.
  if (state.problem === errorWords.serverUnreachable) return { title: 'Can’t reach your gateway', detail: state.problem }
  return { title: 'Can’t reach your gateway', detail: [state.problem, asLoaded].filter(Boolean).join(' ') }
}

/** After connecting, the chats come first. */
const askAfterMs = 3_000

/** Limits near or past their end, the fullest first, without those you hid. */
export function usePlanWarnings(gateway: GatewayModel): RoomPlanWarning[] {
  const limits = useModel(profileFeatures(gateway).planLimits)
  const isOnline = gateway.linkState.kind === 'online'
  const bots = gateway.contacts.filter(({ kind }) => kind === 'agent')
  const working = bots.filter(({ activity }) => activity === 'working').length
  // Again as replies end, which used some: at most every five minutes for a Bot (`refresh`).
  useEffect(() => {
    if (!isOnline) return
    const timer = setTimeout(() => void limits.refresh(), askAfterMs)
    return () => clearTimeout(timer)
  }, [limits, isOnline, bots.length, working])
  const found = limits.warnings
  // A chat can run on another model than its Bot's own.
  for (const bot of bots) {
    const warning = gateway.threads.get(bot.id)?.planLimitWarning
    if (!warning) continue
    const same = found.find((other) => other.warning.provider === warning.provider && other.warning.limit.label === warning.limit.label)
    if (!same) found.push({ warning, members: [bot] })
    else if (!same.members.includes(bot)) same.members.push(bot)
  }
  return useShownLimits(found)
}
