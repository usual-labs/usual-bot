/**
 * The words and rules of the cards that wait on you, without their views: the web's cards and the
 * iPhone trial's (`Mobile/src/Cards.tsx`) say and answer the same.
 */
import type { ApprovalKind } from '@/model/chat/approvalWords'
import type { ApprovalChoice, ClarifyPrompt, SecretPrompt } from '@/model/chat/prompts'

export const approvalTitles: Record<ApprovalChoice, string> = { once: 'Allow Once', session: 'Allow in This Chat', always: 'Always Allow', deny: 'Don’t Allow' }

/** What a choice covers, from Hermes. On a folder or site, `once` lasts until the sandbox is switched off and `always` saves the rule. */
export function approvalExplanation(choice: ApprovalChoice, kind: ApprovalKind, agentName: string): string {
  const command = kind === 'command'
  switch (choice) {
    case 'once':
      return command ? 'This time only.' : 'Until the sandbox is switched off.'
    case 'session':
      return command ? 'Commands like this one, in this chat.' : 'For this chat.'
    case 'always':
      return command ? `Every chat with ${agentName}, from now on.` : `Saved as a rule for ${agentName}.`
    case 'deny':
      return `Skips it. ${agentName} is told and carries on.`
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
