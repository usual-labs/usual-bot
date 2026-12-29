/**
 * A message to the main Bot for setup the app has no screen of its own for. It opens on a short list of
 * prepared messages, or on the message a caller wrote (`askHermes(…)`), which you can change before Send
 * puts it in the main Bot's chat and opens that chat.
 *
 * `AskHermesHost` is mounted once in the shell and shows each request in turn, over Settings too
 * (the Mac shows it in the window in front; a page has one). Send closes Settings by opening the
 * chat, as iPhone's does once the sheet has gone.
 */
import { AudioLines, ChevronRight, HardDrive, KeyRound, type LucideIcon, Mail, MessagesSquare, Puzzle, Stethoscope, Terminal } from 'lucide-react'
import { useEffect, useState } from 'react'
import { Button } from '@/components/ui/button'
import { Textarea } from '@/components/ui/textarea'
import { CopyButton } from '@/components/CopyButton'
import { askHermesMessage, askHermesRequests, type AskHermesRequest, type AskHermesTopicId, askHermesTopics } from '@/features/askHermes/askHermes'
import { hasSecretTool } from '@/features/askHermes/secretTool'
import { SheetForm, SheetSection } from '@/features/profile/SheetForm'
import { WorthDoingRow } from '@/features/settings/gateway/WorthDoingRow'
import { useShellNavigation } from '@/features/shell/navigation'
import { gatewayName } from '@/features/sidebar/GatewayStatusButton'
import { describeError } from '@/gateway/errors'
import { showBot } from '@/model/bots/editing'
import { gatewayCheckup } from '@/model/checkup/GatewayCheckup'
import { isLocalTerminal, terminalBackendName } from '@/model/chat/terminalBackend'
import type { GatewayModel } from '@/model/gateway/GatewayModel'
import { mainBotState, mainBotTerminal, prepareMainBot, sendToMainBot } from '@/model/mainBot'
import { useModel } from '@/model/observable'
import { useActiveGateway, useApp } from '@/model/react'

const topicIcons: Record<AskHermesTopicId, LucideIcon> = {
  email: Mail,
  skill: Puzzle,
  voice: AudioLines,
  backup: HardDrive,
  messaging: MessagesSquare,
  trouble: Stethoscope
}

/** Shows Ask Hermes when something asks, one request at a time. */
export function AskHermesHost() {
  const requests = useModel(askHermesRequests)
  const gateway = useActiveGateway()
  if (!requests.shown || !gateway) return null
  return <AskHermesSheet key={`${gateway.id}:${requests.serial}`} gateway={gateway} request={requests.shown} close={() => askHermesRequests.close()} />
}

function AskHermesSheet({ gateway, request, close }: { gateway: GatewayModel; request: AskHermesRequest; close: () => void }) {
  const app = useApp()
  useModel(gateway)
  useModel(gateway.plugin)
  const checkup = useModel(gatewayCheckup(gateway))
  const pluginRow = checkup.worthDoing.find((row) => row.kind === 'pluginMissing' || row.kind === 'pluginBroken' || row.kind === 'usualPluginUpdate' || row.kind === 'pluginRestart')
  const navigation = useShellNavigation()
  const secretTool = hasSecretTool(gateway.plugin)
  // A prepared message says all it needs to, and may be the plugin's own.
  const offersPlugin = !secretTool && !request.isPrepared
  // Where it opened: the list, or straight on a caller's message.
  const [opensOnMessage] = useState(request.message !== undefined)
  const [message, setMessage] = useState(() => (request.message === undefined ? '' : request.isPrepared ? request.message : askHermesMessage(request.message, secretTool)))
  const [command, setCommand] = useState(request.command)
  const [isWriting, setWriting] = useState(request.message !== undefined)
  const [isSending, setSending] = useState(false)
  const [problem, setProblem] = useState<string | null>(null)

  const state = mainBotState(gateway)
  const thread = state.kind === 'ready' ? gateway.existingThread(state.bot.id) : null
  useModel(thread)
  const online = gateway.linkState.kind === 'online'
  useEffect(() => prepareMainBot(gateway), [gateway, state.kind])

  const terminal = mainBotTerminal(gateway)
  const sandbox = terminal && !isLocalTerminal(terminal) ? terminalBackendName(terminal) : null
  const machine = gatewayName(app.activeGateway ?? gateway.summary) || 'your Hermes'
  const canSend = online && message.trim() !== '' && state.kind === 'ready'

  const send = () => {
    if (!canSend || isSending) return
    setSending(true)
    setProblem(null)
    sendToMainBot(gateway, message).then(
      (bot) => {
        close()
        navigation.openContact(bot.id)
      },
      (error) => {
        setProblem(describeError(error))
        setSending(false)
      }
    )
  }

  return (
    <SheetForm
      title="Ask Hermes"
      description="A message to your main Bot, for setup Usual Bot has no screen for."
      back={isWriting && !opensOnMessage ? { label: 'Back to the list', perform: () => setWriting(false) } : null}
      cancel={close}
      action={isWriting ? { title: 'Send', enabled: canSend, perform: send } : null}
      busy={isSending ? 'Sending…' : null}
    >
      {isWriting ? (
        <>
          <SheetSection title={<label htmlFor="ask-hermes-message">This goes to your main Bot. Change it if you like.</label>}>
            <Textarea id="ask-hermes-message" className="min-h-[120px] bg-surface text-[14px]" value={message} onChange={(event) => setMessage(event.target.value)} />
          </SheetSection>
          <ul className="flex flex-col gap-2 text-[13px] text-secondary-ink">
            <li className="flex items-start gap-2">
              <Terminal aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
              It may run commands on {machine}. You approve each one.
            </li>
            {(secretTool || offersPlugin) && (
              <li className="flex items-start gap-2">
                <KeyRound aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
                {secretTool ? 'Keys go in a private card, never in the chat.' : 'Install the Usual Bot plugin, so keys go in a private card, not the chat.'}
              </li>
            )}
          </ul>
          {/* Settings › Gateway's own row, whose message takes this one's place. */}
          {offersPlugin && pluginRow && (
            <SheetSection>
              <WorthDoingRow gateway={gateway} row={pluginRow} name={machine} onDraft={setMessage} />
            </SheetSection>
          )}
          {sandbox && (
            <SheetSection>
              <p className="text-[13px] text-ink">Your main Bot runs commands in {sandbox}, so it can’t change Hermes.</p>
              {command && (
                <div className="flex flex-col items-start gap-2">
                  <p className="text-[13px] text-ink">Run this on {machine} instead:</p>
                  <code className="w-full rounded-lg bg-code-fill p-2.5 font-mono text-[13px] text-ink select-text">{command}</code>
                  <CopyButton text={command} accessibleLabel="Copy the command" />
                </div>
              )}
            </SheetSection>
          )}
          <MainBotStatus gateway={gateway} online={online} onProblem={setProblem} />
          {problem && (
            <p role="alert" className="text-[13px] text-danger">
              {problem}
            </p>
          )}
        </>
      ) : (
        <SheetSection title="What should Hermes set up?" footer="Your main Bot does it in its chat. You see the message first.">
          <div className="flex flex-col divide-y divide-border overflow-hidden rounded-xl border border-border bg-surface">
            {askHermesTopics.map((topic) => {
              const Icon = topicIcons[topic.id]
              return (
                <button
                  key={topic.id}
                  type="button"
                  className="flex min-h-11 cursor-pointer items-center gap-3 px-3 py-2 text-left text-[14px] text-ink outline-none hover:bg-selection focus-visible:bg-selection"
                  onClick={() => {
                    setMessage(askHermesMessage(topic.request, secretTool))
                    setCommand(topic.command)
                    setProblem(null)
                    setWriting(true)
                  }}
                >
                  <Icon aria-hidden="true" className="size-4 shrink-0 text-secondary-ink" />
                  <span className="min-w-0 flex-1">{topic.title}</span>
                  <ChevronRight aria-hidden="true" className="size-4 text-secondary-ink" />
                </button>
              )
            })}
          </div>
        </SheetSection>
      )}
    </SheetForm>
  )
}

/** The main Bot hidden or missing, Hermes offline, or a reply running: what's wrong and one thing to do. */
function MainBotStatus({ gateway, online, onProblem }: { gateway: GatewayModel; online: boolean; onProblem: (problem: string) => void }) {
  const state = mainBotState(gateway)
  const thread = state.kind === 'ready' ? gateway.existingThread(state.bot.id) : null
  useModel(thread)
  const [showing, setShowing] = useState(false)
  let text: string | null
  let action: { title: string; label: string; perform: () => void } | null = null
  switch (state.kind) {
    case 'ready':
      // A reply running: the message waits in the chat's queue.
      text = !online ? 'The gateway is offline. Send once it’s back.' : thread?.canQueue ? `${state.bot.name} is replying. Your message goes next.` : null
      break
    case 'hidden': {
      const bot = state.bot
      text = `${bot.name}, your main Bot, is hidden.`
      action = {
        title: 'Show',
        label: `Show ${bot.name}`,
        perform: () => {
          setShowing(true)
          showBot(gateway, bot)
            .catch((error) => onProblem(`${bot.name} couldn’t be shown. ${describeError(error)}`))
            .finally(() => setShowing(false))
        }
      }
      break
    }
    case 'missing':
      text = 'Your main Bot hasn’t loaded yet. Try again soon.'
      break
  }
  if (!text) return null
  return (
    <div role="status" className="flex items-center gap-2 rounded-xl border border-border bg-surface px-3 py-2.5 text-[13px] text-ink">
      <span className="min-w-0 flex-1">{text}</span>
      {action && (
        <Button type="button" variant="outline" size="sm" aria-label={action.label} disabled={showing} onClick={action.perform}>
          {action.title}
        </Button>
      )}
    </div>
  )
}
