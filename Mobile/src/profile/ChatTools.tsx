/** What you can do with the chat or room a page is about: find in it, go to a day, keep a copy, link to it. The page is over it. */
import { useEffect, useState } from 'react'
import { useLoadedFinder } from '@/features/thread/chatFinder'
import type { ChatThread } from '@/model/chat/ChatThread'
import { offersExport } from '@/model/chat/chatExport'
import type { Contact } from '@/model/contact'
import type { GatewayModel } from '@/model/gateway/GatewayModel'
import { openExport } from '../chat/ExportSheet'
import { openGoTo } from '../chat/GoTo'
import { Tile } from '../kit/more'
import { Group, Row } from '../kit/rows'
import { copyLink } from '../list/menus'
import { returnToChat } from '../navigation'

/** The page has slid away by then; a keyboard that comes while it does is put away again. */
const slidMs = 600

export function ChatTools({ gateway, contact, thread }: { gateway: GatewayModel; contact: Contact; thread: ChatThread | null }) {
  const { id, name } = contact
  const isRoom = contact.kind === 'room'
  // Only while its conversation is under this page.
  const finder = useLoadedFinder(id)
  const [isCopied, setCopied] = useState(false)
  useEffect(() => {
    if (!isCopied) return
    const timer = setTimeout(() => setCopied(false), 2_000)
    return () => clearTimeout(timer)
  }, [isCopied])
  const back = () => returnToChat(id, name)
  const find = () => {
    back()
    setTimeout(() => finder?.open(), slidMs)
  }
  const exports = !isRoom && offersExport(gateway, thread)
  if (!finder && !exports && gateway.isDemo) return null
  return (
    <Group>
      {finder && <Row label={isRoom ? 'Find in Room' : 'Find in Chat'} leading={<Tile symbol="magnifyingglass" color="gray" />} onPress={find} hint="Touching and holding the name over the messages does it too" />}
      {finder && <Row label="Go To" leading={<Tile symbol="list.bullet.indent" color="orange" />} opens onPress={() => openGoTo(finder, back)} hint="Lists the days and your messages" />}
      {exports && thread && <Row label="Export Chat" leading={<Tile symbol="square.and.arrow.up" color="blue" />} opens onPress={() => openExport(gateway, contact, thread)} />}
      {!gateway.isDemo && <Row label="Copy Link" value={isCopied ? 'Copied' : undefined} leading={<Tile symbol="link" color="green" />} onPress={() => void copyLink(gateway, id).then(() => setCopied(true))} />}
    </Group>
  )
}
