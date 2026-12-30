/**
 * Reply shading in the demo, on the Mac (`App.tsx`), as the iPhone has none. `replyShades.json` is what the
 * decision model made of the long replies in the demo's chats (December 2026), by `replyId`: a reply whose
 * words change since shows without shades until it's scored again. Any key will do, and none is kept.
 */
import { replyShades } from '@/model/chat/shades/ReplyShades'
import { scoringKeys } from '@/model/settings/scoringKeys'

export function shadeDemo() {
  scoringKeys.isDemo = true
  replyShades.useDemo(async () => {
    const { default: levels } = await import('./replyShades.json')
    // As long as the model takes, so the shades come in as they would.
    await new Promise((resolve) => setTimeout(resolve, 300))
    return levels
  })
}
