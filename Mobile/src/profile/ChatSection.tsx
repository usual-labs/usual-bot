/** This chat's own settings on its Bot's profile: the model, how hard it thinks, how full it is. */
import { separator } from '@/components/menu'
import { levelName, shortModel, takesReasoning, thinkingName } from '@/features/composer/modelChoices'
import { contextRowValue, contextTitle, isFilling } from '@/features/profile/ContextPage'
import type { ChatThread } from '@/model/chat/ChatThread'
import { modelLevels, shownReasoning } from '@/model/chat/chatModel'
import type { Contact } from '@/model/contact'
import type { GatewayModel } from '@/model/gateway/GatewayModel'
import type { MenuEntry } from '../kit/Menu'
import { MenuRow, Ring, Tile } from '../kit/more'
import { usePages } from '../kit/pages'
import { Group, Row } from '../kit/rows'
import { icon } from '../kit/symbols'
import { useTheme } from '../theme'
import { ContextPage } from './ContextPage'
import { ModelPage } from './ModelPage'

export function ChatSection({ gateway, contact, thread }: { gateway: GatewayModel; contact: Contact; thread: ChatThread }) {
  const pages = usePages()
  const theme = useTheme()
  const { model } = thread
  if (!model) return null
  const context = thread.usage?.context
  const level = shownReasoning(thread.modelProviders, model)
  const levels = modelLevels(thread.modelProviders, model).map((item): MenuEntry => ({ kind: 'item', label: levelName(item), checked: item === level, onSelect: () => item !== level && thread.setReasoning(item) }))
  if (level) levels.push(separator, { kind: 'item', label: `Make Default for ${contact.name}`, icon: icon('pin'), onSelect: () => void thread.makeReasoningDefault() })
  return (
    <Group title="This Chat">
      <Row label="Model" value={shortModel(model.name)} leading={<Tile symbol="cpu.fill" color="blue" />} opens onPress={() => pages.push({ title: 'Model', name: 'model', render: (close) => <ModelPage gateway={gateway} id={contact.id} thread={thread} close={close} /> })} hint="Shows the models you can switch this chat to" />
      {takesReasoning(thread.modelProviders, model) && <MenuRow label="Thinking" value={thinkingName(level)} entries={levels} leading={<Tile symbol="brain" color="purple" />} hint="How hard the Bot thinks in this chat" />}
      {context && (
        <Row label={contextTitle} value={contextRowValue(context)} leading={<Tile symbol="gauge.with.dots.needle.33percent" color="gray" />} trailing={<Ring share={context.percent / 100} color={isFilling(context) ? theme.needsYouInk : undefined} />} opens onPress={() => pages.push({ title: contextTitle, name: 'context', render: () => <ContextPage thread={thread} /> })} />
      )}
    </Group>
  )
}
