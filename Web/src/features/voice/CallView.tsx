/**
 * Placeholder for the port of UsualUI/Call/CallView.swift (the Mac's `CallBar`): a voice call with a
 * Bot. The shell shows it under the chat's header while `useShell().calling` is that Bot; `onEnd`
 * ends it. Start one with `useShell().startCall(contactId)` (the message box's call button, the
 * phone header's ⋯ › Voice Call, ⌘K).
 */
import { Button } from '@/components/ui/button'

export function CallView(props: { gatewayId: string; contactId: string; onEnd: () => void }) {
  return (
    <div className="mx-auto flex w-full max-w-md items-center gap-3 rounded-full bg-floating px-4 py-2 shadow-float" data-gateway={props.gatewayId}>
      <span className="min-w-0 flex-1 truncate text-[13px] text-secondary-ink">Voice calls are coming soon to Usual Bot for the web.</span>
      <Button size="sm" variant="secondary" onClick={props.onEnd}>
        End
      </Button>
    </div>
  )
}
