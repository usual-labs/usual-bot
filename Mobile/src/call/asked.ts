/** A voice chat asked for from outside the chat (Siri, the Action button): it starts once the chat is open, unlocked and not replying, as its button would. */
import type { GatewayModel } from '@/model/gateway/GatewayModel'
import { watch } from '@/model/watch/watch'
import { native as lock } from '../../modules/app-lock'
import { chatOnScreen } from '../navigation'
import { page } from '../phone/page'
import { calls } from './current'

/** Then it's let go, so a chat that couldn't open doesn't start the microphone when you next look at it. */
const askLimitMs = 120_000
const lookMs = 250

let latest = 0

export async function callWhenFree(gateway: GatewayModel, chat: string) {
  const ask = ++latest
  const deadline = Date.now() + askLimitMs
  while (Date.now() < deadline && ask === latest) {
    const thread = gateway.existingThread(chat)
    if (page.isFocused && chatOnScreen() === chat && thread?.phase === 'ready' && thread.isAttached && !thread.state.isRunning && !(await lock?.state())?.isLocked) {
      watch('call.asked', { waited_ms: Date.now() - (deadline - askLimitMs) })
      return calls.start(gateway, chat)
    }
    await new Promise((resolve) => setTimeout(resolve, lookMs))
  }
  watch('call.ask_dropped', { newer: ask !== latest })
}
