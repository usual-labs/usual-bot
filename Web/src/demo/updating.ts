/** The update screen at one of its steps, where it stays until you leave; the chats then show the rest, as after a real update. */
import type { GatewayModel } from '@/model/gateway/GatewayModel'
import { gatewayCheckup } from '@/model/checkup/GatewayCheckup'
import { type UpdateStep, updateWait } from '@/model/checkup/updateWait'

const partMs = 4_000

export function showDemoUpdate(model: GatewayModel, step: UpdateStep) {
  updateWait.showDemo(step)
  const stop = updateWait.subscribe(() => {
    if (updateWait.isOpen) return
    stop()
    if (step === 'done' || step === 'failed') return
    const checkup = gatewayCheckup(model)
    const say = (kind: 'updating' | 'done' | null, isRestarting = false) => () => {
      checkup.isRestarting = isRestarting
      model.plugin.keep(kind && { kind })
    }
    const parts = [say('updating', true), say('done'), say(null)]
    if (step !== 'restarting') parts.unshift(say('updating'))
    // Bots finish first.
    if (step === 'busy') parts.unshift(() => {})
    parts.forEach((part, index) => (index === 0 ? part() : setTimeout(part, index * partMs)))
  })
}
