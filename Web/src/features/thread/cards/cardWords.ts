/**
 * The words and rules of the cards that wait on you, without their views: the web's cards and the
 * iPhone's (`Mobile/src/cards/`) say and answer the same.
 */
import type { ApprovalKind } from '@/model/chat/approvalWords'
import type { ConnectionTarget } from '@/model/apps/connectionTarget'
import { type ConnectionCard, connectionOffer, isList } from '@/model/chat/connectionRequest'
import type { ApprovalChoice, ClarifyPrompt, SecretPrompt, VaultPrompt } from '@/model/chat/prompts'

export const approvalTitles: Record<ApprovalChoice, string> = { once: 'Allow once', session: 'Allow in this chat', always: 'Always allow', deny: 'Don’t allow' }

/** What a choice covers, from Hermes. On a folder or site, `once` lasts until the sandbox is switched off and `always` saves the rule. */
export function approvalExplanation(choice: ApprovalChoice, kind: ApprovalKind, agentName: string): string {
  const command = kind === 'command'
  switch (choice) {
    case 'once':
      return command ? 'Runs this command this time only.' : 'Allows it until the sandbox is switched off.'
    case 'session':
      return command ? 'Allows commands like this one for the rest of this chat.' : 'Allows it for the rest of this chat.'
    case 'always':
      return command ? `Allows commands like this one in every chat with ${agentName}, from now on.` : `Saves it as a rule for ${agentName}, from now on.`
    case 'deny':
      return `Doesn’t run it. ${agentName} is told and carries on.`
  }
}

/** The line under the buttons for a choice that covers more than this once. */
export function approvalScope(choice: ApprovalChoice, kind: ApprovalKind, agentName: string): string | null {
  const command = kind === 'command'
  switch (choice) {
    case 'session':
      return command ? '“Allow in this chat” covers commands like this one until the chat ends.' : '“Allow in this chat” covers it until the chat ends.'
    case 'always':
      return command ? `“Always allow” covers commands like this one in every chat with ${agentName}.` : `“Always allow” saves it as a rule for ${agentName}.`
    case 'once':
      return command ? null : '“Allow once” lasts until the sandbox is switched off.'
    default:
      return null
  }
}

/** Allows more than this one command. */
export const isWider = (choice: ApprovalChoice) => choice === 'always' || choice === 'session'

export type Answers = Record<string, string[]>

/** Typed text replaces a single choice and adds to multiple ones. */
export function questionAnswers(prompt: ClarifyPrompt, picked: Answers, typed: Record<string, string>): Answers {
  const result: Answers = {}
  for (const question of prompt.questions) {
    const own = (typed[question.id] ?? '').trim()
    const chosen = picked[question.id] ?? []
    result[question.id] = own === '' ? chosen : question.allowsMultiple ? [...chosen, own] : [own]
  }
  return result
}

/** Every question has an answer. */
export function isComplete(prompt: ClarifyPrompt, answers: Answers): boolean {
  return prompt.questions.every((question) => (answers[question.id] ?? []).length > 0)
}

/** The card's heading. */
export function secretTitle(prompt: SecretPrompt, agentName: string): string {
  return prompt.prompt.kind === 'secret' ? `${agentName} needs a secret` : `${agentName} needs your sudo password`
}

export function vaultTitle(prompt: VaultPrompt, agentName: string): string {
  switch (prompt.prompt.kind) {
    case 'unlock':
      return `${agentName} needs ${prompt.prompt.displayName} unlocked`
    case 'saveLogin':
      return `${agentName} needs a login to save`
    case 'code':
      return `${agentName} needs a one-time code`
  }
}

export function vaultNote(prompt: VaultPrompt, agentName: string): string {
  switch (prompt.prompt.kind) {
    case 'unlock':
      return `It stays unlocked for this session. ${agentName} never sees the master password.`
    case 'saveLogin':
      return `It’s saved in the vault and filled in here. ${agentName} never sees the password.`
    case 'code':
      return prompt.prompt.hint ?? 'The code you got by phone, email or app goes straight into the page.'
  }
}

/** Shown in full, so you can check the address before you type anything for it. */
export function vaultSite(prompt: VaultPrompt): string | null {
  if (prompt.prompt.kind === 'saveLogin') return prompt.prompt.origin
  if (prompt.prompt.kind === 'code') return prompt.prompt.site ?? null
  return null
}

/** Apps' names in a sentence. */
export const appList = new Intl.ListFormat(undefined, { type: 'conjunction' })

export function connectTitle(card: ConnectionCard, agentName: string): string {
  if (isList(card.request)) return `${agentName} wants you to connect apps`
  return `${agentName} wants to connect ${appList.format(card.request.targets.map((target) => target.title))}`
}

/** Where you sign in, and who keeps it. */
export function connectNote(card: ConnectionCard, agentName: string): string {
  const first = card.request.targets.find((target) => target.instructions)?.instructions
  if (first) return first
  if (card.request.targets.every((target) => target.kind === 'mcp')) return `You sign in on the app’s own page. Hermes keeps the sign-in on your gateway for ${agentName}.`
  return `You sign in on the app’s own page. Hermes keeps the account in your Nous Portal for ${agentName}.`
}

/** Where one app is at. */
export function connectStatus(target: ConnectionTarget, isOpened: boolean): string | null {
  switch (target.state) {
    case 'connected':
      return 'Connected'
    case 'skipped':
      return 'Not now'
    case 'not_connected':
      return 'Not connected'
    case 'failed':
      return target.detail ? `Couldn’t connect: ${target.detail}` : 'Couldn’t connect. Try again.'
    case 'expired':
      return 'The sign-in link expired. Try again.'
    case 'pending':
    case 'initiated': {
      const offer = connectionOffer(target)
      if (offer.kind === 'elsewhere') return target.needsCredentials ? 'Needs details typed in. Set it up in the Hermes app.' : 'Set this up in the Hermes app.'
      // An MCP install or switch-on works on the gateway; a sign-in waits for its page.
      if (offer.kind === 'preparing') return target.kind === 'mcp' && target.action !== 'authorize' ? 'Connecting…' : 'Getting the sign-in page…'
      if (offer.kind === 'signIn' && isOpened) return 'Waiting for you to finish signing in…'
      return target.detail ?? null
    }
  }
}
