/** What a Bot may do without asking: what you allowed in its chat, and its Always-allow rules, which can be taken back. */
import { useEffect, useState } from 'react'
import { type AllowRule, gatewayAllowLists, isGlob, ruleCovers } from '@/model/chat/alwaysAllowList'
import type { GatewayModel } from '@/model/gateway/GatewayModel'
import { useModel } from '@/model/observable'
import { useThread } from '@/model/react'
import { watch } from '@/model/watch/watch'
import { confirm } from '../kit/dialogs'
import { RowButton, unloaded } from '../kit/more'
import { openSheet } from '../kit/pages'
import { Group, Note, PageScroll, Row } from '../kit/rows'
import { isOnline, useBot } from './useBot'

/** Over a chat; a profile has it as a page. */
export const openAllowed = (gateway: GatewayModel, id: string) => openSheet({ title: 'What You’ve Allowed', name: 'allowed', render: () => <AllowedPage gateway={gateway} id={id} /> })

export function AllowedPage({ gateway, id }: { gateway: GatewayModel; id: string }) {
  const contact = useBot(gateway, id)
  const list = useModel(contact && gatewayAllowLists(gateway).list(contact))
  const thread = useThread(id)
  const [isRemoving, setRemoving] = useState(false)
  const online = isOnline(gateway) || gateway.isDemo
  useEffect(() => {
    void list?.refresh()
  }, [list, online])
  if (!contact || !list) return <PageScroll />
  const { name } = contact
  const remove = async (rule: AllowRule) => {
    const message = `${name} will ask you again before it runs ${isGlob(rule) ? `commands matching “${rule}”` : `“${rule}”`}. This changes ${name}’s settings on the gateway, for every chat and routine.`
    if (!(await confirm({ title: `Remove “${rule}”?`, message, action: 'Remove Rule', destructive: true }))) return
    setRemoving(true)
    watch('allowed.removed', { ok: await list.remove(rule) })
    setRemoving(false)
  }
  const config = `See command_allowlist in ${name}’s config.yaml on the gateway.`
  return (
    <PageScroll>
      {thread && (
        <Group title="In This Chat" footer="These last until the gateway restarts or the chat is summarised.">
          {thread.allowedInChat.length === 0 && <Note>Nothing yet. Choosing Allow in this chat on a card adds the command here.</Note>}
          {thread.allowedInChat.map((command) => (
            <Row key={command} label={command} detail="And commands like it" />
          ))}
          {thread.allowedInChat.length > 0 && thread.hidesAllowedLine && <Row label="Show Above the Message Box" tone="accent" onPress={() => thread.showAllowedLine()} />}
        </Group>
      )}
      <Group title="Always Allowed" footer={`${name} runs these without asking, in every chat, room and routine. Hermes saves one when you choose Always allow on a card. Removing one makes ${name} ask again; it never allows anything new.`}>
        {unloaded(list, 'Loading the rules…', () => list.refresh())}
        {list.phase === 'failed' && <Note>{`Hermes saves them there. ${config}`}</Note>}
        {list.phase === 'ready' && list.isOldFormat && <Note>{`${name} has rules saved in an older form Usual Bot can’t read. Hermes still uses them. ${config}`}</Note>}
        {list.phase === 'ready' && !list.isOldFormat && list.rules.length === 0 && <Note>None. Choosing Always allow on a card adds a rule here.</Note>}
        {list.phase === 'ready' && list.rules.map((rule) => <Row key={rule} label={rule} detail={ruleCovers(rule)} trailing={<RowButton title="Remove" label={`Remove “${rule}”`} tone="danger" disabled={!online || isRemoving} onPress={() => void remove(rule)} />} />)}
        {!online && list.rules.length > 0 && <Note>Rules can be removed once the gateway is back.</Note>}
        {list.problem && <Note tone="danger">{list.problem}</Note>}
      </Group>
    </PageScroll>
  )
}
