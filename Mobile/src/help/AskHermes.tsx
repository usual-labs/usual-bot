/** Ask Hermes: a message to the main Bot for setup the app has no screen for, which you see and can change before it goes. */
import { useEffect, useState } from 'react'
import * as Clipboard from 'expo-clipboard'
import { askHermesMessage, type AskHermesRequest, type AskHermesTopicId, askHermesTopics } from '@/features/askHermes/askHermes'
import { hasSecretTool } from '@/features/askHermes/secretTool'
import { usePluginInstall } from '@/features/settings/PluginInstallControl'
import { gatewayName } from '@/features/sidebar/GatewayStatusButton'
import { describeError } from '@/gateway/errors'
import { showBot } from '@/model/bots/editing'
import { isLocalTerminal, terminalBackendName } from '@/model/chat/terminalBackend'
import type { GatewayModel } from '@/model/gateway/GatewayModel'
import { mainBotState, mainBotTerminal, prepareMainBot, sendToMainBot } from '@/model/mainBot'
import { useModel } from '@/model/observable'
import { useActiveGateway, useApp } from '@/model/react'
import { stopwatch, watch } from '@/model/watch/watch'
import { Form } from '../kit/Form'
import { Fact, RowButton } from '../kit/more'
import { type Page, usePages } from '../kit/pages'
import { Group, Note, PageScroll, Row, TextRow } from '../kit/rows'
import { openChat } from '../navigation'

const symbols: Record<AskHermesTopicId, string> = { email: 'envelope', skill: 'puzzlepiece', voice: 'waveform', backup: 'externaldrive', messaging: 'bubble.left.and.bubble.right', trouble: 'stethoscope' }

/** The list, or straight on a caller's message. */
export const askHermesPage = (request: AskHermesRequest): Page => ({ title: 'Ask Hermes', name: 'ask_hermes', render: () => (request.message === undefined ? <Topics /> : <Message request={request} />) })

function Topics() {
  const { push } = usePages()
  return (
    <PageScroll>
      <Group title="What should Hermes set up?" footer="Your main Bot does it in its chat. You see the message first.">
        {askHermesTopics.map(({ id, title, request, command }) => (
          <Row key={id} label={title} symbol={symbols[id]} opens onPress={() => push({ title: 'Ask Hermes', name: `ask_hermes_${id}`, render: () => <Message request={{ message: request, command }} /> })} />
        ))}
      </Group>
    </PageScroll>
  )
}

function Message({ request }: { request: AskHermesRequest }) {
  const gateway = useActiveGateway()
  return gateway ? <Written key={gateway.id} gateway={gateway} request={request} /> : <PageScroll />
}

function Written({ gateway, request }: { gateway: GatewayModel; request: AskHermesRequest }) {
  const app = useApp()
  useModel(gateway.plugin)
  const secretTool = hasSecretTool(gateway.plugin)
  // A prepared message says all it needs to, and may be the plugin's own.
  const offersPlugin = !secretTool && !request.isPrepared
  const [message, setMessage] = useState(() => (request.isPrepared ? (request.message ?? '') : askHermesMessage(request.message ?? '', secretTool)))
  const [isSending, setSending] = useState(false)
  const [problem, setProblem] = useState<string | null>(null)
  const state = mainBotState(gateway)
  const thread = useModel(state.kind === 'ready' ? gateway.existingThread(state.bot.id) : null)
  const online = gateway.linkState.kind === 'online'
  useEffect(() => prepareMainBot(gateway), [gateway, state.kind])

  const terminal = mainBotTerminal(gateway)
  const sandbox = terminal && !isLocalTerminal(terminal) ? terminalBackendName(terminal) : null
  const machine = gatewayName(app.activeGateway ?? gateway.summary) || 'your Hermes'
  const send = async () => {
    const ms = stopwatch()
    setSending(true)
    setProblem(null)
    try {
      const bot = await sendToMainBot(gateway, message)
      watch('ask_hermes.sent', { ms: ms() })
      openChat(bot.id, bot.name)
    } catch (error) {
      watch('ask_hermes.failed', { ms: ms() })
      setProblem(describeError(error))
      setSending(false)
    }
  }
  const show = async () => {
    if (state.kind !== 'hidden') return
    try {
      await showBot(gateway, state.bot)
    } catch (error) {
      setProblem(`${state.bot.name} couldn’t be shown. ${describeError(error)}`)
    }
  }
  return (
    <Form action={{ title: 'Send', isEnabled: online && message.trim() !== '' && state.kind === 'ready', run: () => void send() }} isBusy={isSending} problem={problem}>
      <Group title="This goes to your main Bot. Change it if you like.">
        <TextRow label="Message to your main Bot" isHidden multiline value={message} onChangeText={setMessage} editable={!isSending} autoCapitalize="sentences" autoCorrect />
      </Group>
      <MainBotNotice gateway={gateway} canQueue={thread?.canQueue === true} show={() => void show()} />
      <Group>
        <Row label={`It may run commands on ${machine}. You approve each one.`} symbol="terminal" />
        {(secretTool || offersPlugin) && <Row label={secretTool ? 'Keys go in a private card, never in the chat.' : 'Install the Usual Bot plugin, so keys go in a private card, not the chat.'} symbol="key" />}
        {offersPlugin && <PluginRow gateway={gateway} online={online || gateway.isDemo} write={setMessage} />}
      </Group>
      {sandbox && (
        <Group>
          <Note tone="ink">
            Your main Bot runs commands in {sandbox}, so it can’t change Hermes.{request.command ? ` Run this on ${machine} instead:` : ''}
          </Note>
          {request.command && (
            <Fact label="Command" mono>
              {request.command}
            </Fact>
          )}
          {request.command && <Row label="Copy the Command" tone="accent" onPress={() => void Clipboard.setStringAsync(request.command!)} />}
        </Group>
      )}
    </Form>
  )
}

/** The main Bot hidden or missing, Hermes offline, or a reply running: what's wrong and the one thing to do. */
export function MainBotNotice({ gateway, canQueue = false, show }: { gateway: GatewayModel; canQueue?: boolean; show: () => void }) {
  const state = mainBotState(gateway)
  if (state.kind === 'hidden') {
    return (
      <Group>
        <Row label={`${state.bot.name}, your main Bot, is hidden.`} trailing={<RowButton title="Show" label={`Show ${state.bot.name}`} onPress={show} />} />
      </Group>
    )
  }
  const words = state.kind === 'missing' ? 'Your main Bot isn’t here yet. Try again once your Bots load.' : gateway.linkState.kind !== 'online' ? 'Hermes is offline. Send once it’s back.' : canQueue ? `${state.bot.name} is replying. Your message goes next.` : null
  if (!words) return null
  return (
    <Group>
      <Note tone="ink">{words}</Note>
    </Group>
  )
}

/** Its message takes this one's place. */
function PluginRow({ gateway, online, write }: { gateway: GatewayModel; online: boolean; write: (message: string) => void }) {
  const { status, line, button, request } = usePluginInstall(gateway, false)
  const isOffered = button === 'install' || button === 'update'
  return <Row label="Usual Bot Plugin" detail={status?.text ?? line.text} isBusy={status === null} trailing={isOffered ? <RowButton title={button === 'update' ? 'Update' : 'Install'} label={`${button === 'update' ? 'Update' : 'Install'} the Usual Bot plugin`} disabled={!online} onPress={() => write(request)} /> : <></>} />
}
