/**
 * A secret or a sudo password Hermes asks for, and what a Bot needs for its vault: a master
 * password, a login to save, or a one-time code. What you type stays on the card, and goes when you
 * answer, skip, or leave the chat.
 */
import { useState } from 'react'
import { StyleSheet, Switch, Text, View } from 'react-native'
import { secretTitle, vaultNote, vaultSite, vaultTitle } from '@/features/thread/cards/cardWords'
import type { ChatThread } from '@/model/chat/ChatThread'
import type { SecretPrompt, VaultPrompt } from '@/model/chat/prompts'
import { watch } from '@/model/watch/watch'
import { Button, Field } from '../Controls'
import { middle } from '../kit/rows'
import { useTheme } from '../theme'
import { Card, CodeBox, Reconnecting, Side, Words } from './Card'

/** Never offered to Passwords, never learned by the keyboard. */
const hidden = { secureTextEntry: true, textContentType: 'none', autoComplete: 'off', spellCheck: false } as const

export function Secret({ prompt, thread, name }: { prompt: SecretPrompt; thread: ChatThread; name: string }) {
  const [value, setValue] = useState('')
  const asked = prompt.prompt
  const isSecret = asked.kind === 'secret'
  const code = isSecret ? asked.name : asked.command
  const canSend = thread.answersGo && value !== ''
  const send = () => {
    if (!canSend) return
    watch('card.answered', { card: asked.kind })
    setValue('')
    thread.answerSecret(prompt, value)
  }
  return (
    <Card title={secretTitle(prompt, name)} symbol={isSecret ? 'key' : 'lock'}>
      {isSecret && asked.message ? <Words lines={6}>{asked.message}</Words> : null}
      {isSecret && asked.help ? <Words tone="secondary">{asked.help}</Words> : null}
      {code ? <CodeBox>{code}</CodeBox> : null}
      <Field label={isSecret ? 'Secret' : 'Password'} value={value} onChangeText={setValue} onSubmitEditing={send} {...hidden} />
      {thread.isLinkUnencrypted && <Words tone="needsYou">This gateway uses plain http, so others on your network could read what you send.</Words>}
      <Side>
        <Button
          title="Skip"
          fills
          disabled={!thread.answersGo}
          onPress={() => {
            setValue('')
            thread.skipSecret(prompt)
          }}
        />
        <Button title={thread.isLinkUnencrypted ? 'Send Unencrypted' : 'Send'} fills prominent disabled={!canSend} onPress={send} />
      </Side>
      {!thread.answersGo && <Reconnecting />}
    </Card>
  )
}

/** It goes to the vault or the page, not to the Bot's model. */
export function Vault({ prompt, thread, name }: { prompt: VaultPrompt; thread: ChatThread; name: string }) {
  const theme = useTheme()
  const [identifier, setIdentifier] = useState('')
  const [secret, setSecret] = useState('')
  const [allows, setAllows] = useState(false)
  const { kind } = prompt.prompt
  const isLogin = kind === 'saveLogin'
  const isUnencrypted = thread.isLinkUnencrypted
  const canSend = thread.answersGo && secret !== '' && (!isLogin || identifier !== '') && (!isUnencrypted || allows)
  const site = vaultSite(prompt)
  const clear = () => {
    setIdentifier('')
    setSecret('')
    setAllows(false)
  }
  const send = () => {
    if (!canSend) return
    watch('card.answered', { card: `vault_${kind}` })
    if (thread.answerVault(prompt, secret, isLogin ? identifier : null, allows)) clear()
  }
  return (
    <Card title={vaultTitle(prompt, name)} symbol="lock">
      {site ? <CodeBox>{site}</CodeBox> : null}
      <Words tone="secondary">{vaultNote(prompt, name)}</Words>
      {isLogin && <Field label="Email or username" value={identifier} onChangeText={setIdentifier} textContentType="none" autoComplete="off" keyboardType="email-address" />}
      {kind === 'code' ? (
        <Field label="Code" value={secret} onChangeText={setSecret} onSubmitEditing={send} textContentType="oneTimeCode" autoComplete="one-time-code" keyboardType="number-pad" secureTextEntry />
      ) : (
        <Field label={kind === 'unlock' ? 'Master password' : 'Password'} value={secret} onChangeText={setSecret} onSubmitEditing={send} {...hidden} />
      )}
      {isUnencrypted && (
        <View style={[styles.consent, { backgroundColor: theme.needsYouFill }]}>
          <Words tone="needsYou">This gateway uses plain http, so this could be read on the network. It’s safe only inside a tunnel such as Tailscale.</Words>
          <View style={styles.allow}>
            <Text style={{ flex: 1, color: theme.ink, fontSize: 16 }}>Send it anyway</Text>
            <Switch style={middle} value={allows} onValueChange={setAllows} accessibilityLabel="Send it anyway" />
          </View>
        </View>
      )}
      <Side>
        <Button
          title={kind === 'unlock' ? 'Keep Locked' : 'Skip'}
          fills
          disabled={!thread.answersGo}
          onPress={() => {
            clear()
            thread.skipVault(prompt)
          }}
        />
        <Button title="Send" fills prominent disabled={!canSend} onPress={send} />
      </Side>
      {!thread.answersGo && <Reconnecting />}
    </Card>
  )
}

const styles = StyleSheet.create({
  consent: { borderRadius: 14, padding: 12, gap: 8 },
  allow: { flexDirection: 'row', alignItems: 'center', gap: 12 }
})
