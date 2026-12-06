/**
 * Placeholder for the port of UsualUI/Thread/ThreadPane.swift: a Bot's conversation and, under it,
 * the message box (`Composer`). The shell draws the chat's header (name, link note, the Bot's
 * computer, browser and terminal buttons) above this and the terminal drawer below it, so this
 * fills the space between. It's mounted once per open chat (`key` is the contact).
 */
import { ComingSoon } from '@/components/ComingSoon'

export function ThreadPane(props: { gatewayId: string; contactId: string }) {
  return (
    <div className="flex h-full flex-col" data-gateway={props.gatewayId} data-contact={props.contactId}>
      <ComingSoon title="The conversation shows here." />
    </div>
  )
}
