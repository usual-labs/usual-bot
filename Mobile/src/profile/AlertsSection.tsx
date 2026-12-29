/** What a Bot's chat or a room notifies you about, and its mute: on a profile and a room's details. */
import { useState } from 'react'
import { describeError } from '@/gateway/errors'
import type { Contact } from '@/model/contact'
import type { GatewayModel } from '@/model/gateway/GatewayModel'
import { alertsOf, type ChatAlertRules } from '@/model/notifications/alertRules'
import { alertLevels, alertsSummary, isMuted, levelExplanation, levelTitle, muteLengths, muteTitle } from '@/model/notifications/chatAlerts'
import { useModel } from '@/model/observable'
import { watch } from '@/model/watch/watch'
import { MenuRow, RowButton } from '../kit/more'
import { Group, Note, Picker, Row } from '../kit/rows'
import { useNow } from './useBot'

/** Why they can't change now; `null` when they can. */
export function alertsLocked(gateway: GatewayModel, rules: ChatAlertRules): string | null {
  return !rules.isSettled || (rules.onGateway && !gateway.isDemo && !gateway.onlineLink) ? 'Connect to your gateway to change this.' : null
}

export function AlertsSection({ gateway, contact }: { gateway: GatewayModel; contact: Contact }) {
  const rules = useModel(alertsOf(gateway))
  const [problem, setProblem] = useState<string | null>(null)
  const [isSaving, setSaving] = useState(false)
  const now = useNow(60_000)
  const alerts = rules.alerts(contact.id)
  const locked = alertsLocked(gateway, rules)
  const disabled = locked !== null || isSaving
  const save = async (what: string, change: Promise<void>) => {
    setProblem(null)
    setSaving(true)
    try {
      await change
      watch('alerts.changed', { what })
    } catch (error) {
      setProblem(`Couldn’t change notifications. ${describeError(error)}`)
    }
    setSaving(false)
  }
  return (
    <Group title="Notifications" footer={`${levelExplanation(alerts.level)} ${locked ?? rules.hereOnly(gateway.plugin) ?? 'The same on all your devices.'}`}>
      <Picker label="Notify Me" value={alerts.level} disabled={disabled} options={alertLevels.map((value) => ({ value, label: levelTitle(value) }))} onChange={(level) => void save('level', rules.setLevel(contact.id, level))} />
      {isMuted(alerts, now) ? (
        <Row label={alertsSummary(alerts, now) ?? ''} trailing={<RowButton title="Unmute" disabled={disabled} onPress={() => void save('unmute', rules.mute(contact.id, null))} />} />
      ) : (
        <MenuRow label="Mute" value="Off" disabled={disabled} entries={muteLengths.map((length) => ({ kind: 'item', label: muteTitle(length), onSelect: () => void save('mute', rules.mute(contact.id, length)) }))} />
      )}
      {problem && <Note tone="danger">{problem}</Note>}
    </Group>
  )
}
