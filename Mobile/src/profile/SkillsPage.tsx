/** The Bot's skills, most used first, each with a switch. */
import { useEffect } from 'react'
import type { GatewayModel } from '@/model/gateway/GatewayModel'
import { useModel } from '@/model/observable'
import type { SkillList } from '@/model/skills/SkillList'
import { SwitchRow, unloaded } from '../kit/more'
import { Group, Note, PageScroll } from '../kit/rows'
import { isOnline, useBot } from './useBot'

export function SkillsPage({ gateway, id, list: shared }: { gateway: GatewayModel; id: string; list: SkillList }) {
  const contact = useBot(gateway, id)
  const list = useModel(shared)
  const online = isOnline(gateway)
  useEffect(() => {
    if (online) void shared.refresh()
  }, [shared, online])
  return (
    <PageScroll>
      <Group footer={`Type / in the chat to use a skill. ${contact?.name ?? 'The Bot'} also picks them up on its own when they fit.`}>
        {unloaded(list, 'Loading skills…', () => list.refresh())}
        {list.phase === 'ready' && list.skills.length === 0 && <Note>No skills yet.</Note>}
        {list.phase === 'ready' && list.skills.map((skill) => <SwitchRow key={skill.name} label={skill.name} detail={skill.description} isOn={skill.enabled} onChange={(isOn) => list.setEnabled(isOn, skill)} />)}
        {list.problem && <Note tone="danger">{list.problem}</Note>}
      </Group>
    </PageScroll>
  )
}
