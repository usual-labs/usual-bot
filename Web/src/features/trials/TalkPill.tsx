/** Push to talk's pill at the bottom of the screen, as the main window says it goes. */
import { PushToTalkPill } from '@/features/voice/PushToTalkPill'
import { useDesk } from '@/features/trials/useDesk'
import type { PushToTalk } from '@/model/voice/pushToTalk'

export function TalkPill() {
  const { pill } = useDesk()
  if (!pill || pill.phase.kind === 'idle') return null
  // The pill only reads these.
  return <PushToTalkPill talk={pill as unknown as PushToTalk} keyName={pill.keyName} atBottom />
}
