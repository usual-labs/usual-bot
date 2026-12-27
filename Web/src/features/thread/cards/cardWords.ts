/**
 * The words and rules of the cards that wait on you, without their views: the web's cards and the
 * iPhone trial's (`Mobile/src/Cards.tsx`) say and answer the same.
 */
import type { ApprovalKind } from '@/model/chat/approvalWords'
import type { ApprovalChoice, ClarifyPrompt, SecretPrompt } from '@/model/chat/prompts'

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
