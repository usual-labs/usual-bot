/**
 * Port of HermesKit/Stores/Demo+AskHermes.swift: the Home main Bot's answer to Ask Hermes's
 * "Connect email", and where it runs commands.
 *
 * Query switch: `?demo-sandbox` (the main Bot runs commands in Docker, so Ask Hermes shows the
 * command to run).
 */
import { registerDemo } from '@/demo/registry'
import type { ChatThread } from '@/model/chat/ChatThread'
import { demoMainBotSends } from '@/model/mainBot'

type Step = [pause: number, type: string, payload: Record<string, unknown>]

registerDemo((model, context) => {
  // The Home main Bot runs commands on the gateway's computer, or in Docker.
  if (model.contacts.some((contact) => contact.id === 'default')) {
    model.thread('default').terminalBackend = context.flags.has('demo-sandbox') ? 'docker' : 'local'
  }
})

/** The main Bot answers "Connect email" with its plan, as a real one is asked to: it looks first, then asks before changing anything. */
function playAskHermesReply(thread: ChatThread, text: string): boolean {
  if (thread.contactId !== 'default' || !/email/i.test(text)) return false
  thread.state.sendLocally(text)
  thread.update()
  const command = { command: 'hermes connectors list' }
  const script: Step[] = [
    [0.3, 'thinking.delta', { text: '(¬‿¬) pondering...' }],
    [0.8, 'tool.start', { tool_id: 'demo-mail', name: 'terminal', context: 'hermes connectors list', args: command }],
    [1.1, 'tool.complete', { tool_id: 'demo-mail', duration_s: 1.1, result: { output: 'gmail             not connected\ngoogle_calendar   not connected', exit_code: 0 } }],
    ...[
      'Gmail and Google Calendar can both connect. Here’s my plan:\n\n',
      '1. I send you a Google sign-in link. You allow access there, not here.\n',
      '2. I check it works by reading the subjects of your last three emails.\n',
      '3. I add your calendar the same way.\n\n',
      'Nothing changes until you say go. Shall I start?'
    ].map((words, index): Step => [index === 0 ? 1.0 : 0.35, 'message.delta', { text: words }]),
    [0.3, 'message.complete', {}]
  ]
  thread.playDemoScript(script)
  return true
}

demoMainBotSends.push((_gateway, thread, text, files) => files.length === 0 && playAskHermesReply(thread, text))
