/**
 * Port of App/macOS/PushToTalkSettings.swift: Settings › General › Push to Talk, the key, who hears
 * you, and whether the reply is read aloud. Wide pages only, as it needs a keyboard.
 *
 * The Mac hears the key in any app once Input Monitoring is on; a page has no such permission and
 * hears it only while it's in front, so there's nothing to ask for and the footer says so instead.
 * The Mac's "Quick Message's last Bot" is the chat on screen here, as the web has no Quick Message.
 */
import { isAppleKeyboard } from '@/features/shell/keyboard'
import { SettingsPicker, SettingsSection, SettingsToggle } from '@/features/settings/parts'
import { useModel } from '@/model/observable'
import { useActiveGateway } from '@/model/react'
import { PushToTalk } from '@/model/voice/pushToTalk'
import { holdKeyChoices, pushToTalkChoices, type HoldKeyCode } from '@/model/voice/pushToTalkKey'
import { isDesktop } from '@/lib/desktop'

export function PushToTalkSettings() {
  const choices = useModel(pushToTalkChoices)
  const gateway = useActiveGateway()
  const keys = holdKeyChoices(isAppleKeyboard())
  const chosen = keys.find((choice) => choice.code === choices.key) ?? null
  const recipient = gateway ? choices.recipient(gateway.id) : ''
  return (
    <SettingsSection title="Push to Talk" footer={footer(chosen?.shortLabel ?? null)}>
      <SettingsPicker
        label="Hold to talk"
        value={chosen?.code ?? ''}
        onChange={(value) => choices.choose(value === '' ? null : (value as HoldKeyCode))}
        choices={[{ value: '', label: 'Off' }, ...keys.map((choice) => ({ value: choice.code, label: choice.label }))]}
      />
      {chosen && gateway && (
        <SettingsPicker
          label="Send to"
          value={recipient}
          onChange={(value) => choices.setRecipient(gateway.id, value)}
          choices={[
            { value: '', label: 'The chat on screen' },
            ...(PushToTalk.pickIsMissing(gateway, recipient) ? [{ value: recipient, label: 'A Bot that’s gone' }] : []),
            ...PushToTalk.recipients(gateway).map((contact) => ({ value: contact.id, label: contact.name }))
          ]}
        />
      )}
      {chosen && <SettingsToggle label="Read Bot replies aloud" checked={choices.readsReply()} onChange={(on) => choices.setReadsReply(on)} />}
    </SettingsSection>
  )
}

function footer(key: string | null): string {
  if (key === null) {
    return isDesktop
      ? 'Hold a key to talk to a Bot, and let go to send. It works only while Usual Bot is in front, not from another app. The microphone is on only while you hold it.'
      : 'Hold a key to talk to a Bot, and let go to send. The browser passes the key on only while Usual Bot is in front, so it doesn’t work from another tab or app. The microphone is on only while you hold it.'
  }
  return `Hold ${key} and talk, then let go to send. Esc, another key or a click cancels. Speech is heard by the gateway’s speech-to-text, as dictation is. With no chat on screen, it goes to your first Bot. Only while Usual Bot is in front.`
}
