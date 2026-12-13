/**
 * The installed app's ways in, mounted once by the shell: the shortcuts on its icon (the
 * manifest's `shortcuts`, from App/QuickActions.swift: Waiting on you and New message; the
 * iPhone's latest Bots need a list that changes, which a manifest can't hold), and what another
 * app shared to it (`share_target`). Plus ReplyHaptic.swift's soft tap on a phone as a Bot's
 * message lands in the chat or room on screen.
 */
import { useEffect } from 'react'
import { toast } from 'sonner'
import { useShell } from '@/features/shell/ShellContext'
import { useIsPhone, useShellNavigation } from '@/features/shell/navigation'
import { WaitingSheet } from '@/features/sidebar/WaitingOnYou'
import { SendToSheet } from '@/features/installed/SendToSheet'
import type { TranscriptItem } from '@/model/chat/transcriptItem'
import type { GatewayModel } from '@/model/gateway/GatewayModel'
import { type Launch, parseLaunch, takeShared } from '@/model/share/shared'

// Read as the page loads, before the shell moves `/` to the last chat and drops the query.
let launch: Launch | null = typeof window === 'undefined' ? null : parseLaunch(window.location.search)

export function AppEntries({ gateway }: { gateway: GatewayModel }) {
  const shell = useShell()
  const navigation = useShellNavigation()
  const isPhone = useIsPhone()

  useEffect(() => {
    const asked = launch
    launch = null
    if (!asked) return
    const open = (id: string) => navigation.openContact(id)
    if (asked.kind === 'waiting') shell.showDialog((close) => <WaitingSheet gateway={gateway} openChat={open} close={close} />)
    else if (asked.kind === 'new') shell.showDialog((close) => <SendToSheet gateway={gateway} item={null} open={open} close={close} />)
    else {
      void takeShared().then((item) => {
        if (item) shell.showDialog((close) => <SendToSheet gateway={gateway} item={item} open={open} close={close} />)
        else toast('Nothing came through from the share', { description: 'Try sharing it again.' })
      })
    }
    // Once, on the gateway the page opened on.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  useReplyTap(gateway, isPhone)
  return null
}

// MARK: - A soft tap as a reply lands (ReplyHaptic.swift)

/** What the chat on screen holds, to tell a message arriving from one loaded or scrolled to. */
export interface ReplyCount {
  chat: string
  /** A reloaded transcript counts afresh: its messages aren't arriving. */
  load: number
  replies: number
}

const isBotReply = (item: TranscriptItem) => item.content.kind === 'assistant' || item.content.kind === 'member'

export function replyCount(gateway: GatewayModel): ReplyCount | null {
  const id = gateway.visibleContactId
  if (!id || !gateway.isShown(id)) return null
  const room = gateway.room(id)
  if (room) return { chat: id, load: 0, replies: room.state.items.filter(isBotReply).length }
  const thread = gateway.existingThread(id)
  return thread ? { chat: id, load: thread.transcriptLoad, replies: thread.state.items.filter(isBotReply).length } : null
}

/** Whether a Bot's message landed between two counts: the same chat, not reloaded, one more. */
export function replyLanded(before: ReplyCount | null, now: ReplyCount | null): boolean {
  return before !== null && now !== null && before.chat === now.chat && before.load === now.load && now.replies > before.replies
}

/** On a phone only, as on the iPhone and not the Mac; browsers without `vibrate` (Safari) stay still. */
function useReplyTap(gateway: GatewayModel, isPhone: boolean) {
  useEffect(() => {
    if (!isPhone || typeof navigator === 'undefined' || typeof navigator.vibrate !== 'function') return
    let last = replyCount(gateway)
    let offSource = () => {}
    let source: object | null = null
    const check = () => {
      const now = replyCount(gateway)
      if (replyLanded(last, now)) navigator.vibrate(8)
      last = now
      // Follow the chat on screen: its messages don't always change the gateway.
      const id = gateway.visibleContactId
      const next = id ? (gateway.room(id) ?? gateway.existingThread(id)) : null
      if (next !== source) {
        offSource()
        source = next
        offSource = next ? next.subscribe(check) : () => {}
      }
    }
    const offGateway = gateway.subscribe(check)
    check()
    return () => {
      offGateway()
      offSource()
    }
  }, [gateway, isPhone])
}
