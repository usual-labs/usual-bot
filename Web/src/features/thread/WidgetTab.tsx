/**
 * A widget in a tab: the page a message showed, live, with the whole tab for it. It's a copy of its own, which
 * writes to the same chat and is read again when a turn there may have changed it.
 */
import { CircleAlert, WifiOff } from 'lucide-react'
import { useSyncExternalStore } from 'react'
import { Button } from '@/components/ui/button'
import { TabLoading, TabNote } from '@/features/pane/TabNote'
import { useOwnWindowChat } from '@/features/pane/useOwnWindowChat'
import { WidgetFrame } from '@/features/thread/InlineWidget'
import { useWidgetPage } from '@/features/thread/widgetPage'
import { widgetName } from '@/model/chat/widgetDirective'
import { type Contact, profileOf } from '@/model/contact'
import type { GatewayModel } from '@/model/gateway/GatewayModel'
import type { WidgetTab as Tab } from '@/model/pane/tabs'

const never = () => () => undefined

export function WidgetTab({ gateway, contact, tab: { path, profile } }: { gateway: GatewayModel; contact: Contact; tab: Tab }) {
  // A room's widgets can't write to it, here or in the message.
  const writes = profile === undefined && contact.kind === 'agent'
  useOwnWindowChat(gateway, contact, writes)
  const isOnline = useSyncExternalStore(gateway.subscribe, () => gateway.linkState.isOnline)
  const thread = useSyncExternalStore(gateway.subscribe, () => gateway.existingThread(contact.id))
  const turn = useSyncExternalStore(thread?.subscribe ?? never, () => thread?.turnsEnded ?? 0)
  const { phase, retry } = useWidgetPage({ gatewayId: gateway.id, profile: profile ?? (writes ? profileOf(contact) : null), sessionId: contact.chatId ?? null, isDemo: gateway.isDemo, isOnline }, path, turn)
  const name = widgetName(path)
  return (
    <section aria-label={name} className="relative h-full bg-pane" data-slot="widget">
      {phase.kind === 'loaded' ? (
        <WidgetFrame key={phase.html} html={phase.html} name={name} send={writes ? (prompt) => gateway.thread(contact.id).sendFromWidget(prompt) : null} fills />
      ) : phase.kind === 'offline' ? (
        <TabNote icon={WifiOff} text="Usual Bot isn’t connected to the gateway. This widget loads when it is." />
      ) : phase.kind === 'failed' ? (
        <TabNote icon={CircleAlert} title={`Couldn’t open ${name}`} text={phase.reason}>
          <Button type="button" variant="outline" size="sm" className="rounded-full px-3.5" onClick={retry}>
            Try Again
          </Button>
        </TabNote>
      ) : (
        <TabLoading name={name} />
      )}
    </section>
  )
}
