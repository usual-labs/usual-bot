/**
 * Port of HermesKit/Chat/ChatThread.swift's answers to approvals and questions,
 * ChatThread+Secrets.swift and ChatThread+Vault.swift. A mixin of `ChatThread`.
 *
 * Every answer leaves this page once: notices name what was asked for, never the answer.
 */
import type { ChatThread } from '@/model/chat/ChatThread'
import {
  type ApprovalChoice,
  type ApprovalPrompt,
  type ClarifyPrompt,
  clarifySummary,
  encodeClarifyAnswer,
  parseVault,
  type RequestLike,
  type SecretPrompt,
  shortCommand,
  type VaultPrompt,
  vaultSentNotice,
  vaultSkipped,
  vaultSkippedNotice,
  vaultTimedOutNotice,
  vaultValue
} from '@/model/chat/prompts'
import { used } from '@/model/watch/used'

export class ThreadPrompts {
  /**
   * The question a message typed in the box answers, as in Grok ("Or answer in the chat below"): the
   * only one waiting, asking one thing with one answer. Otherwise the card takes the answers, and a
   * message steers the turn as usual.
   */
  get questionTheBoxAnswers(): ClarifyPrompt | null {
    const questions = (this as unknown as ChatThread).questions
    const prompt = questions[0]
    if (questions.length !== 1 || prompt.questions.length !== 1 || prompt.questions[0].allowsMultiple) return null
    return prompt
  }

  /** What you type into a prompt crosses a network unencrypted on its way to the gateway. Vault answers then need your say-so each time. */
  get isLinkUnencrypted(): boolean {
    const context = (this as unknown as ChatThread).context
    return context.isUnencrypted ? context.isUnencrypted() : true
  }

  /** An answer can go: the link is up, or the demo, which answers nothing but shows the card go. */
  get answersGo(): boolean {
    const thread = this as unknown as ChatThread
    return thread.context.link() !== null || thread.isDemo
  }

  /** Sends an answer back to the gateway by the request's ID: through the link, or the request itself. */
  respondTo(this: ChatThread, id: string, result: Record<string, unknown>) {
    const request = this.liveRequests.get(id)
    this.liveRequests.delete(id)
    if (this.context.link()?.respond?.(id, result)) return
    request?.respond(result)
  }

  // MARK: - Approvals and questions

  /** Answers an approval request. */
  answerApproval(this: ChatThread, approval: ApprovalPrompt, choice: ApprovalChoice) {
    if (!this.approvals.some((item) => item.id === approval.id) || !this.answersGo) return
    used('approval')
    this.approvals = this.approvals.filter((item) => item.id !== approval.id)
    const command = shortCommand(approval)
    this.state.addAnswered({ command, choice, subject: approval.kind ?? 'command' })
    if (choice === 'session' && !this.allowedInChat.includes(command)) {
      this.allowedInChat = [...this.allowedInChat, command]
      this.hidesAllowedLine = false
    }
    this.respondTo(approval.id, { choice })
    this.announceRequests()
    this.update()
  }

  /** Hides the “Allowed in this chat” line. What Hermes allowed stays allowed, and listed. */
  hideAllowedInChat(this: ChatThread) {
    this.hidesAllowedLine = true
    this.update()
  }

  /** Brings the line back after ✕. */
  showAllowedLine(this: ChatThread) {
    this.hidesAllowedLine = false
    this.update()
  }

  /** Answers the Bot's questions. `picked` maps each question ID to the chosen or typed answers. */
  answerQuestion(this: ChatThread, prompt: ClarifyPrompt, picked: Record<string, string[]>) {
    if (!this.questions.some((item) => item.id === prompt.id) || !this.answersGo) return
    used('approval')
    this.questions = this.questions.filter((item) => item.id !== prompt.id)
    const answers: Record<string, string | null> = {}
    for (const question of prompt.questions) {
      const values = picked[question.id] ?? []
      answers[question.id] = values.length === 0 ? null : encodeClarifyAnswer(values, question)
    }
    this.state.steerLocally(clarifySummary(prompt, picked))
    this.respondTo(prompt.id, { answers, outcome: 'submitted' })
    this.announceRequests()
    this.update()
  }

  /** Declines to answer; the Bot carries on without the answers. */
  skipQuestion(this: ChatThread, prompt: ClarifyPrompt) {
    if (!this.questions.some((item) => item.id === prompt.id) || !this.answersGo) return
    this.questions = this.questions.filter((item) => item.id !== prompt.id)
    this.state.addNotice('You skipped the question')
    this.respondTo(prompt.id, { outcome: 'cancelled' })
    this.announceRequests()
    this.update()
  }

  // MARK: - Secrets (ChatThread+Secrets.swift)

  /** Sends the value to the gateway. It goes nowhere else. An empty value means "skipped" to the gateway, so that's `skipSecret`'s job. */
  answerSecret(this: ChatThread, prompt: SecretPrompt, value: string) {
    if (value === '' || !this.secrets.some((item) => item.id === prompt.id) || !this.answersGo) return
    used('approval')
    this.secrets = this.secrets.filter((item) => item.id !== prompt.id)
    this.state.addNotice(prompt.prompt.kind === 'secret' ? `You sent ${prompt.prompt.name}` : 'You sent the sudo password')
    this.respondTo(prompt.id, { value })
    this.announceRequests()
    this.update()
  }

  /** Declines to answer; the Bot carries on without it. */
  skipSecret(this: ChatThread, prompt: SecretPrompt) {
    if (!this.secrets.some((item) => item.id === prompt.id) || !this.answersGo) return
    this.secrets = this.secrets.filter((item) => item.id !== prompt.id)
    this.state.addNotice(prompt.prompt.kind === 'secret' ? `You skipped ${prompt.prompt.name}` : 'You skipped the sudo password')
    this.respondTo(prompt.id, { value: '' })
    this.announceRequests()
    this.update()
  }

  /** Removes a prompt the gateway withdrew. Returns whether `id` was one. */
  withdrawSecret(this: ChatThread, id: string, timedOut: boolean): boolean {
    const prompt = this.secrets.find((item) => item.id === id)
    if (!prompt) return false
    this.secrets = this.secrets.filter((item) => item !== prompt)
    if (timedOut) {
      this.state.addNotice(
        prompt.prompt.kind === 'secret' ? `Nobody answered in time, so ${prompt.prompt.name} wasn’t set.` : 'Nobody answered in time, so the sudo password wasn’t sent.'
      )
    }
    return true
  }

  // MARK: - Vault (ChatThread+Vault.swift)

  /**
   * Takes over the prompts still waiting when the chat attaches. One that can't be shown isn't
   * skipped on the canonical protocol, where a skip settles it for every app and the official one
   * may still answer it.
   */
  adoptVaultPrompts(this: ChatThread, requests: RequestLike[]) {
    this.vaultPrompts = requests.map(parseVault).filter((prompt): prompt is VaultPrompt => prompt !== null)
  }

  /**
   * Answers a vault prompt. Returns whether it went out: not while something is missing, and on an
   * unencrypted address not unless `allowingUnencrypted`. The answer isn't kept or recorded.
   */
  answerVault(this: ChatThread, prompt: VaultPrompt, secret: string, identifier: string | null = null, allowingUnencrypted = false): boolean {
    if (!this.vaultPrompts.some((item) => item.id === prompt.id) || !this.answersGo) return false
    if (!allowingUnencrypted && this.isLinkUnencrypted) return false
    const value = vaultValue(prompt, secret, identifier)
    if (value === null) return false
    used('approval')
    this.vaultPrompts = this.vaultPrompts.filter((item) => item.id !== prompt.id)
    this.state.addNotice(vaultSentNotice(prompt))
    this.respondTo(prompt.id, { value })
    this.announceRequests()
    this.update()
    return true
  }

  /** Declines a vault prompt: an empty value tells the Bot you skipped it. */
  skipVault(this: ChatThread, prompt: VaultPrompt) {
    if (!this.vaultPrompts.some((item) => item.id === prompt.id) || !this.answersGo) return
    this.vaultPrompts = this.vaultPrompts.filter((item) => item.id !== prompt.id)
    this.state.addNotice(vaultSkippedNotice(prompt))
    this.respondTo(prompt.id, { ...vaultSkipped })
    this.announceRequests()
    this.update()
  }

  /** Takes away a vault prompt the gateway withdrew. `false` if `id` isn't one. */
  withdrawVaultPrompt(this: ChatThread, id: string, timedOut: boolean): boolean {
    const prompt = this.vaultPrompts.find((item) => item.id === id)
    if (!prompt) return false
    this.vaultPrompts = this.vaultPrompts.filter((item) => item !== prompt)
    if (timedOut) this.state.addNotice(vaultTimedOutNotice(prompt))
    return true
  }
}
