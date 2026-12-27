/**
 * Port of App/macOS/PushToTalkSettings.swift: Settings › General › Push to Talk, the key, who hears
 * you, and whether the reply is read aloud. It needs a keyboard, so a phone has none.
 *
 * Usual Bot Desktop hears the key in any app once Input Monitoring is on, as the Mac app does. A page
 * in a browser hears it only while it's in front, so there it says that instead, and with nobody
 * picked it talks to the chat on screen, as a browser has no Quick Message.
 */
import type { DesktopTalkKey, DesktopTalkStatus, DesktopTrials } from '@shared/desktopTrials'
import { type ReactNode, useCallback, useEffect, useState } from 'react'
import { Button } from '@/components/ui/button'
import { isAppleKeyboard } from '@/features/shell/keyboard'
import { SettingsActions, SettingsNote, SettingsPicker, SettingsSection, SettingsToggle } from '@/features/settings/parts'
import { chooseTalkKey, talkKey, talkKeyChoices } from '@/features/trials/talkKeys'
import { useModel } from '@/model/observable'
import { useActiveGateway } from '@/model/react'
import { PushToTalk } from '@/model/voice/pushToTalk'
import { holdKeyChoices, pushToTalkChoices, type HoldKeyCode } from '@/model/voice/pushToTalkKey'
import { desktopTrials } from '@/lib/desktop'

export function PushToTalkSettings() {
  return desktopTrials ? <EveryApp bridge={desktopTrials} /> : <ThisPage />
}

function ThisPage() {
  const choices = useModel(pushToTalkChoices)
  const keys = holdKeyChoices(isAppleKeyboard())
  const chosen = keys.find((choice) => choice.code === choices.key) ?? null
  return (
    <SettingsSection title="Push to Talk" footer={pageFooter(chosen?.shortLabel ?? null)}>
      <SettingsPicker
        label="Hold to talk"
        value={chosen?.code ?? ''}
        onChange={(value) => choices.choose(value === '' ? null : (value as HoldKeyCode))}
        choices={[{ value: '', label: 'Off' }, ...keys.map((choice) => ({ value: choice.code, label: choice.label }))]}
      />
      {chosen && <WhoHears nobody="The chat on screen" />}
    </SettingsSection>
  )
}

/** Usual Bot Desktop's: a key it hears whatever app is in front. */
export function EveryApp({ bridge }: { bridge: DesktopTrials }) {
  const [key, setKey] = useState<DesktopTalkKey | null>(() => talkKey.get()?.value ?? null)
  const [status, setStatus] = useState<DesktopTalkStatus | null>(null)
  // How it stands now, and again when you come back from System Settings.
  const look = useCallback(
    () =>
      void bridge.talkKey?.().then((now) => {
        setKey(now.key)
        setStatus(now.status)
      }),
    [bridge]
  )
  useEffect(() => {
    look()
    window.addEventListener('focus', look)
    return () => window.removeEventListener('focus', look)
  }, [look])
  const choose = (value: DesktopTalkKey | null) => {
    setKey(value)
    setStatus(null)
    void chooseTalkKey(bridge, value).then(setStatus)
  }
  const chosen = talkKeyChoices.find((choice) => choice.value === key) ?? null
  return (
    <SettingsSection title="Push to Talk" footer={everyAppFooter(chosen)}>
      <SettingsPicker
        label="Hold to talk"
        value={key ?? ''}
        onChange={(value) => choose(value === '' ? null : (value as DesktopTalkKey))}
        choices={[{ value: '', label: 'Off' }, ...talkKeyChoices.map(({ value, label }) => ({ value, label }))]}
      />
      {chosen && (
        <WhoHears nobody="Quick Message’s last Bot">
          {status === 'needsPermission' && (
            <>
              <SettingsNote tone="danger">Needs Input Monitoring to notice the key in other apps.</SettingsNote>
              <SettingsActions>
                <Button type="button" size="sm" variant="outline" onClick={() => void bridge.allow('inputMonitoring').then(look)}>
                  Open Input Monitoring
                </Button>
              </SettingsActions>
            </>
          )}
          {status === 'noHelper' && <SettingsNote tone="danger">Quit and reopen Usual Bot to use the key in other apps.</SettingsNote>}
        </WhoHears>
      )}
    </SettingsSection>
  )
}

function WhoHears({ nobody, children }: { nobody: string; children?: ReactNode }) {
  const choices = useModel(pushToTalkChoices)
  const gateway = useActiveGateway()
  const recipient = gateway ? choices.recipient(gateway.id) : ''
  return (
    <>
      {gateway && (
        <SettingsPicker
          label="Send to"
          value={recipient}
          onChange={(value) => choices.setRecipient(gateway.id, value)}
          choices={[
            { value: '', label: nobody },
            ...(PushToTalk.pickIsMissing(gateway, recipient) ? [{ value: recipient, label: 'A Bot that’s gone' }] : []),
            ...PushToTalk.recipients(gateway).map((contact) => ({ value: contact.id, label: contact.name }))
          ]}
        />
      )}
      <SettingsToggle label="Read Bot replies aloud" checked={choices.readsReply()} onChange={(on) => choices.setReadsReply(on)} />
      {children}
    </>
  )
}

function pageFooter(key: string | null): string {
  if (key === null) return 'Hold a key to talk to a Bot; let go to send. It works while Usual Bot is in front, and the mic is on only while you hold it.'
  return `Hold ${key} and talk; let go to send. Esc cancels. It works while Usual Bot is in front.`
}

export function everyAppFooter(chosen: { value: DesktopTalkKey; shortLabel: string } | null): string {
  if (!chosen) return 'Hold a key in any app to talk to a Bot; let go to send. Usual Bot watches only that key, and the mic is on only while you hold it.'
  const words = `Hold ${chosen.shortLabel} and talk; let go to send. Esc cancels.`
  return chosen.value === 'fn' ? `${words} If Fn also opens emoji or dictation, set System Settings › Keyboard › Press 🌐 key to Do Nothing.` : words
}
