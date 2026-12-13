/** Port of UsualUI/Room/RoomInfo.swift's `RoomPanel.modelLine`: which model a room member answers with. */
import { modelName } from '@/model/chat/modelName'
import type { Contact } from '@/model/contact'
import type { BotPlan } from '@/model/usage/PlanLimitOverview'

/**
 * The model a member answers with: its profile's own, else the gateway's default it runs on, which
 * the roster leaves out and `model.options` names (`running`, read as the panel opens).
 */
export function modelLine(member: Contact, running: BotPlan | undefined): string {
  const model = member.details?.model
  if (model) return [modelName(model), member.details?.provider].filter(Boolean).join(' · ')
  if (!running?.model) return 'The gateway’s default model'
  return `${modelName(running.model)} · ${running.provider.slug}`
}
