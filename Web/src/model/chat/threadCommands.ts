/**
 * Port of HermesKit/Chat/ChatThread+Commands.swift (running), ChatModel.swift's actions,
 * ChatThread+Usage.swift, BotDeliveries.swift's loading and ChatThread+Widgets.swift. A mixin of
 * `ChatThread`.
 */
import { GatewayRPCError } from '@/gateway/channel'
import { describeError } from '@/gateway/errors'
import { at, field, int, nonBlank, str, uuid } from '@/gateway/json'
import type { Link } from '@/gateway/link'
import { parseBotDeliveries, waitingAsks } from '@/model/chat/botTalk'
import type { ChatThread } from '@/model/chat/ChatThread'
import { modelLevels, type ModelSwitch, nearestLevel, parseChatModelProvider, parseChatUsage, parseReasoning, type ReasoningLevel, reportedPromptCache, shownReasoning, tokens } from '@/model/chat/chatModel'
import { goalCommands, controlsGoal, goalWhileReplying, sameGoal } from '@/model/chat/goal'
import { hiddenKind } from '@/model/chat/gatewayTurn'
import { queuedMessage, widgetPrefix, wordsAfter } from '@/model/chat/queuedMessage'
import { parseCommands, type SlashCommand } from '@/model/chat/slashCommand'
import { type ChatModelProvider } from '@/model/chat/chatModel'
import { undelivered, type WidgetAck, widgetSent } from '@/model/chat/widgetIntent'
import { chatPlanLimitWarning, type PlanLimitWarning } from '@/model/usage/planLimit'

export class ThreadCommands {
  /** Compression works between replies, one at a time. */
  get canCompress(): boolean {
    const thread = this as unknown as ChatThread
    return thread.canSend && !thread.state.isRunning && !thread.isCompressing
  }

  /** The subscription limit this chat's model is close to, or past. */
  get planLimitWarning(): PlanLimitWarning | null {
    const thread = this as unknown as ChatThread
    return thread.model ? chatPlanLimitWarning(thread.modelProviders, thread.model.provider, thread.model.name) : null
  }

  /** Whether the gateway gave limits for this chat's provider. Hermes fetches them in the background the first time it's asked. */
  get hasPlanLimits(): boolean {
    const thread = this as unknown as ChatThread
    const provider: ChatModelProvider | undefined = thread.modelProviders.find((item) => item.slug === thread.model?.provider)
    return (provider?.limits.length ?? 0) > 0
  }

  /** The messages to other Bots in this chat still waiting for an answer, by tool call ID. */
  get waitingAsks(): Set<string> {
    const thread = this as unknown as ChatThread
    return waitingAsks(thread.state.items, Date.now(), thread.botDeliveries, thread.botDeliveriesChecked)
  }

  // MARK: - The `/` menu

  /** Loads the `/` menu. Keeps the old list if the gateway can't answer. */
  async loadCommands(this: ChatThread) {
    const sessionId = this.sessionId
    const link = this.context.link()
    if (sessionId === null || !link) return
    const catalog = await link.request('commands.catalog', { session_id: sessionId }).catch(() => undefined)
    if (catalog === undefined) return
    this.commands = parseCommands(catalog)
    this.update()
  }

  /** Runs a command through `command.dispatch` and does what it answers: send a message (a skill), show output, put text back in the message box, or run the command it aliases. */
  async run(this: ChatThread, command: SlashCommand, text: string, sessionId: string, link: Link, depth = 0): Promise<void> {
    const argument = text.slice(command.name.length).trim()
    // The goal shows above the message box, so what its commands print is said there instead.
    const isGoal = goalCommands.has(command.name.toLowerCase())
    const goalBefore = this.goal
    if (this.state.isRunning && command.name.toLowerCase() === '/goal' && !controlsGoal(argument)) {
      // Hermes refuses a new goal mid-reply, in words about its terminal.
      return this.notice(goalWhileReplying)
    }
    try {
      const result = await link.request('command.dispatch', { session_id: sessionId, name: command.name.slice(1), arg: argument })
      const type = str(field(result, 'type'))
      const message = str(field(result, 'message'))
      const notice = nonBlank(str(field(result, 'notice')))
      if (type === 'skill' || type === 'send') {
        if (!message) return
        // The bubble shows what you typed (or the gateway's short form), not the skill's text.
        const shown = nonBlank(str(field(result, 'display'))) ?? text
        // `/goal resume` typed mid-reply: its turn waits for the reply to end.
        if (this.state.isRunning) this.state.steerLocally(shown)
        else this.state.sendLocally(shown)
        if (!isGoal && notice !== undefined) this.state.addNotice(notice)
        this.update()
        await this.submit(message, sessionId, link)
      } else if (type === 'prefill') {
        this.prefill = message ?? null
        if (notice !== undefined) this.state.addNotice(notice)
        this.update()
      } else if (type === 'alias') {
        const target = nonBlank(str(field(result, 'target')))
        if (depth >= 3 || target === undefined) return
        const aliased: SlashCommand = { name: '/' + target.replace(/^\//, ''), description: '', kind: 'command' }
        await this.run(aliased, aliased.name + (argument === '' ? '' : ' ' + argument), sessionId, link, depth + 1)
      } else {
        // `exec` and `plugin`: output to read, no turn.
        if (isGoal) {
          await this.loadGoal()
          if (!sameGoal(this.goal, goalBefore)) return
        }
        this.state.showCommand(text)
        const output = nonBlank(str(field(result, 'output')))
        if (output !== undefined) this.state.addOutput(output)
        else if (notice !== undefined) this.state.addNotice(notice)
        this.update()
      }
    } catch (error) {
      if (error instanceof GatewayRPCError && error.code === 4018 && error.message.startsWith('not a quick/plugin')) {
        // Not a quick, plugin or skill command: a Hermes built-in, which runs as Hermes's own slash command.
        return this.runBuiltin(command, text, sessionId, link)
      }
      this.notice(`${command.name} didn’t run: ${describeError(error)}`)
    }
  }

  async runBuiltin(this: ChatThread, command: SlashCommand, text: string, sessionId: string, link: Link) {
    try {
      const result = await link.request('slash.exec', { session_id: sessionId, command: text }, 120_000)
      const message = nonBlank(str(field(result, 'message')))
      if (str(field(result, 'type')) === 'send' && message !== undefined) {
        // A command that composed the next message (/prompt): send it as yours.
        this.state.sendLocally(message)
        this.update()
        return this.submit(message, sessionId, link)
      }
      this.state.showCommand(text)
      this.state.addOutput(nonBlank(str(field(result, 'output'))) ?? '(no output)')
      const warning = nonBlank(str(field(result, 'warning')))
      if (warning !== undefined) this.state.addNotice(warning)
      this.update()
    } catch (error) {
      this.notice(`${command.name} didn’t run: ${describeError(error)}`)
    }
  }

  // MARK: - Model and thinking (ChatModel.swift)

  /** Loads the models this chat can switch to. Keeps the old list if the gateway can't answer. */
  async loadModels(this: ChatThread) {
    const sessionId = this.sessionId
    const link = this.context.link()
    if (sessionId === null || !link) return
    const result = await link.request('model.options', { session_id: sessionId }, 20_000).catch(() => undefined)
    const providers = field(result, 'providers')
    if (!Array.isArray(providers)) return
    this.modelProviders = providers.map(parseChatModelProvider).filter((provider): provider is ChatModelProvider => provider !== null)
    this.modelsLoadedAt = Date.now()
    this.update()
  }

  /** Loads the catalog again, for its subscription limits, when the last load is over five minutes old. */
  async refreshPlanLimits(this: ChatThread) {
    if (this.modelsLoadedAt !== null && Date.now() - this.modelsLoadedAt < 5 * 60_000) return
    await this.loadModels()
  }

  /** Switches this chat (only this chat: the Bot's default stays) to `name` from `provider`. */
  async setModel(this: ChatThread, name: string, provider: string, confirmed = false): Promise<ModelSwitch> {
    const sessionId = this.sessionId
    const link = this.context.link()
    if (sessionId === null || !link) return { kind: 'failed', message: 'This Bot isn’t connected.' }
    const params: Record<string, unknown> = { session_id: sessionId, key: 'model', value: `${name} --provider ${provider} --session` }
    if (confirmed) params.confirm_expensive_model = true
    try {
      const result = await link.request('config.set', params, 45_000)
      if (field(result, 'confirm_required') === true) {
        return { kind: 'needsConfirmation', message: nonBlank(str(field(result, 'confirm_message'))) ?? `${name} costs more than the model this chat uses.` }
      }
      // The gateway follows up with `session.info`; show the pick until then.
      this.model = { name, provider, reasoning: this.model?.reasoning }
      const warning = nonBlank(str(field(result, 'warning')))
      if (warning !== undefined) this.state.addNotice(warning)
      if (field(result, 'deferred') === true) {
        this.notice(`${name} takes over from your next message.`)
        return { kind: 'next' }
      }
      this.update()
      return { kind: 'switched' }
    } catch (error) {
      return { kind: 'failed', message: describeError(error) }
    }
  }

  /** Sets how hard this chat's Bot thinks. Shows at once; a refusal puts the old level back. */
  setReasoning(this: ChatThread, asked: ReasoningLevel) {
    // A level the model doesn't take goes as the one Hermes would send.
    const level = this.model ? nearestLevel(asked, modelLevels(this.modelProviders, this.model)) : asked
    const sessionId = this.sessionId
    const link = this.context.link()
    if (sessionId === null || !link) {
      // The demo has no gateway: the pick just shows.
      if (this.isDemo && this.model) {
        this.model = { ...this.model, reasoning: level }
        this.update()
      }
      return
    }
    const before = this.model
    if (this.model) this.model = { ...this.model, reasoning: level }
    this.update()
    void link.request('config.set', { session_id: sessionId, key: 'reasoning', value: level }).catch((error) => {
      this.model = before
      this.notice(`Couldn’t change thinking: ${describeError(error)}`)
    })
  }

  /**
   * `/reasoning [level] [--global]`: shows this chat's thinking level, or sets it the way the model
   * menu does (or, with `--global`, as the Bot's default). Hermes's own `/reasoning` would change its
   * command worker, not this chat.
   */
  runReasoningCommand(this: ChatThread, text: string) {
    const sessionId = this.sessionId
    const link = this.context.link()
    if (sessionId === null || !link) return
    this.state.showCommand(text)
    const words = (wordsAfter(['/reasoning'], text) ?? '').split(' ').filter(Boolean)
    const global = words.some((word) => ['--global', '-g', 'global'].includes(word.toLowerCase()))
    const typed = words.filter((word) => !['--global', '-g', 'global', '--session', '-s', 'session'].includes(word.toLowerCase())).join(' ')
    if (typed === '') return this.notice(`Thinking in this chat: ${(this.model ? shownReasoning(this.modelProviders, this.model) : undefined) ?? 'the model’s default'}`)
    // A level the model doesn't take goes as the one Hermes would send; other words go as typed.
    const asked = parseReasoning(typed.toLowerCase())
    const value = asked && this.model ? nearestLevel(asked, modelLevels(this.modelProviders, this.model)) : typed
    this.update()
    const params: Record<string, unknown> = { session_id: sessionId, key: 'reasoning', value }
    if (global) {
      // The Bot's own config; without `profile` the gateway's main profile would change.
      params.scope = 'global'
      params.profile = this.context.profile()
    }
    void link.request('config.set', params).then(
      (result) => {
        const applied = str(field(result, 'value')) ?? value
        const level = parseReasoning(applied.toLowerCase())
        if (level && this.model) this.model = { ...this.model, reasoning: level }
        this.notice(global ? `Thinking set to ${applied} for this Bot` : `Thinking set to ${applied} in this chat`)
      },
      (error) => this.notice(`/reasoning didn’t run: ${describeError(error)}`)
    )
  }

  /** Makes this chat's model the Bot's default, as the official Bots editor does. A pricier model asks first, as switching does. */
  async makeModelDefault(this: ChatThread, confirmed = false): Promise<ModelSwitch> {
    const model = this.model
    const link = this.context.link()
    if (!model || !link) return { kind: 'failed', message: 'This Bot isn’t connected.' }
    const params: Record<string, unknown> = { name: this.context.profile(), model: model.name, provider: model.provider }
    if (confirmed) params.confirm_expensive_model = true
    try {
      const result = await link.request('profiles.configure', params)
      if (field(result, 'confirm_required') === true) {
        return { kind: 'needsConfirmation', message: nonBlank(str(field(result, 'confirm_message'))) ?? `${model.name} costs more than the Bot’s default model.` }
      }
      if (at(result, 'applied', 'model') === false) return { kind: 'failed', message: 'The gateway couldn’t save the Bot’s settings.' }
      this.notice(`${model.name} is now this Bot’s default model.`)
      return { kind: 'switched' }
    } catch (error) {
      return { kind: 'failed', message: describeError(error) }
    }
  }

  /** Makes this chat's thinking level the Bot's default (`agent.reasoning_effort` in its config). */
  async makeReasoningDefault(this: ChatThread) {
    const level = this.model ? shownReasoning(this.modelProviders, this.model) : undefined
    const sessionId = this.sessionId
    const link = this.context.link()
    if (!level || sessionId === null || !link) return
    try {
      await link.request('config.set', { session_id: sessionId, key: 'reasoning', value: level, scope: 'global', profile: this.context.profile() })
      this.notice(`This Bot now thinks at ${level} by default.`)
    } catch (error) {
      this.notice(`Couldn’t change the default thinking: ${describeError(error)}`)
    }
  }

  // MARK: - Usage (ChatThread+Usage.swift)

  /** Asks the gateway how full this chat's context is. Keeps what's known if it can't answer. */
  async loadUsage(this: ChatThread) {
    const sessionId = this.sessionId
    const link = this.context.link()
    if (sessionId === null || !link) return
    const result = await link.request('session.usage', { session_id: sessionId }).catch(() => undefined)
    const usage = parseChatUsage(result)
    if (!usage) return
    // Hermes knows the context only once it has built the chat's agent again, after a restart or a
    // while away, which waits for the next message: until then, the figure known stays.
    if (usage.context || !this.usage?.context) this.usage = usage
    this.notePromptCache({ usage: result })
    this.update()
  }

  /** A report that leaves the field out keeps what's known. */
  notePromptCache(this: ChatThread, payload: unknown) {
    const cache = reportedPromptCache(payload)
    if (cache) this.promptCache = cache
  }

  /** Summarises the older part of the conversation so the Bot has room again. The transcript here stays as it is; a notice says what changed. */
  async compress(this: ChatThread) {
    const sessionId = this.sessionId
    const link = this.context.link()
    if (!this.canCompress || sessionId === null || !link) return
    this.isCompressing = true
    this.update()
    try {
      const result = await link.request('session.compress', { session_id: sessionId }, 300_000)
      const usage = parseChatUsage(field(result, 'usage'))
      if (usage) this.usage = usage
      const summary = field(result, 'summary')
      if (summary !== undefined) {
        // The canonical protocol's receipt: a summary in words rather than token counts.
        if (field(summary, 'noop') === true) this.state.addNotice('There was nothing to compress yet.')
        else if (field(summary, 'aborted') === true) this.state.addNotice('Couldn’t compress: no summary could be written, so nothing changed.')
        else this.state.addNotice(nonBlank(str(field(summary, 'headline'))) ?? 'Compressed the conversation.')
        await this.loadUsage()
        return
      }
      if (str(field(result, 'status')) !== 'compressed' || (int(field(result, 'removed')) ?? 0) <= 0) {
        this.state.addNotice('There was nothing to compress yet.')
        return
      }
      const before = int(field(result, 'before_tokens')) ?? 0
      const after = int(field(result, 'after_tokens')) ?? 0
      this.state.addNotice(`Compressed the conversation from about ${tokens(before)} to ${tokens(after)} tokens.`)
    } catch (error) {
      this.state.addNotice(`Couldn’t compress: ${describeError(error)}`)
    } finally {
      this.isCompressing = false
      this.update()
    }
  }

  // MARK: - Bots talking (BotDeliveries.swift)

  /**
   * Asks Hermes which of this Bot's messages to other Bots are still unanswered. A gateway without
   * the method (Hermes before 0.23.3) leaves it unknown, and the chat goes on guessing from its history.
   */
  async loadBotDeliveries(this: ChatThread) {
    const sent = new Set(this.state.items.flatMap((item) => (item.content.kind === 'botAsk' ? [item.content.ask.id] : [])))
    const link = this.context.link()
    if (!link) return
    const result = await link.request('bot_delivery.list', { profile: this.context.profile() }).catch(() => undefined)
    const deliveries = parseBotDeliveries(result)
    if (!deliveries) return
    this.botDeliveries = deliveries
    this.botDeliveriesChecked = sent
    this.update()
  }

  // MARK: - Widgets (ChatThread+Widgets.swift)

  /**
   * Sends a widget's prompt (`window.hermes.send`) as a hidden turn, as Hermes's desktop app does.
   * It answers once the gateway has it, so a widget can say "saved" only when it was. While a reply
   * runs it waits in the gateway's queue, shown as "From a widget"; it's never steered into the
   * reply. Offline it's refused at once: sent later, it would answer a click from long before.
   */
  async sendFromWidget(this: ChatThread, prompt: string): Promise<WidgetAck> {
    if (this.isDemo && this.canSend) {
      if (this.state.isRunning) {
        this.queue = [...this.queue, queuedMessage(uuid(), prompt, { admissionId: 'demo', isFromWidget: true })]
        this.update()
      } else {
        this.playDemoWidgetTurn(prompt)
      }
      return widgetSent
    }
    const sessionId = this.sessionId
    const link = this.context.link()
    if (!this.canSend || sessionId === null || !link) return undelivered('offline', 'Usual Bot isn’t connected to your gateway right now.')
    this.state.noteHidden(prompt)
    if (this.state.isRunning) {
      const item = queuedMessage(widgetPrefix + uuid(), prompt, { isFromWidget: true })
      this.queue = [...this.queue, item]
      this.update()
      const error = await this.admit(item)
      return error ? undelivered('refused', describeError(error)) : widgetSent
    }
    const id = widgetPrefix + uuid()
    this.sentDirectly.add(id)
    this.state.beginTurn()
    this.widgetTurnRunning = true
    this.update()
    try {
      await link.request('prompt.submit', { session_id: sessionId, text: prompt, display_kind: hiddenKind, submission_id: id })
      return widgetSent
    } catch (error) {
      this.widgetTurnRunning = false
      this.state.endTurnLocally()
      this.update()
      return undelivered('refused', describeError(error))
    }
  }
}
