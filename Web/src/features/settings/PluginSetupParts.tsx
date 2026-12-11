/**
 * Port of UsualUI/Settings/PluginSetupParts.swift: the commands that set up Usual Bot's gateway
 * plugin, and the same steps as a request to a Bot, for a gateway whose own installer
 * (`plugins.manage`) refuses, or a Bot's browser. Ask a Bot opens that Bot's chat with the request
 * typed in its box, for you to read and send; nothing is sent for you.
 */
import { useEffect, useState } from 'react'
import { Button } from '@/components/ui/button'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import type { Contact } from '@/model/contact'

export const SetupCommands = {
  clone: 'git clone https://github.com/usual-labs/usual-bot',
  restart: 'hermes gateway restart',
  script: 'sh usual-bot/Integrations/install-usual-bot.sh',

  get install(): string {
    return [SetupCommands.clone, SetupCommands.script, SetupCommands.restart].join('\n')
  },

  /**
   * Turns real-profile browsing on for `profile` and restarts. The plugin, in every Bot, keeps its
   * browser's flags from then on. The main folder's profile takes no `-p`.
   */
  turnOnBrowser(profile: string): string {
    return [configSet(profile), SetupCommands.restart].join('\n')
  },

  get askInstall(): string {
    return request('Please install the usual-bot plugin for Usual Bot on this gateway.', [cloneStep(), `Run \`${SetupCommands.script}\` and show me what it printed.`])
  },

  askTurnOnBrowser(profile: string, name: string): string {
    return request(`Please set up the Usual Bot browser view for ${name} (Hermes profile \`${profile}\`) on this gateway.`, [
      `Run \`${configSet(profile)}\`, and check that this profile’s browser runs headless.`
    ])
  }
}

const sandboxWarning = 'Run these on the computer the gateway runs on. If your terminal is in a Docker or SSH sandbox, stop and tell me instead.'

function cloneStep(): string {
  return `If there’s no \`usual-bot\` folder in the current directory yet, run \`${SetupCommands.clone}\`.`
}

function configSet(profile: string): string {
  const hermes = profile === 'default' ? 'hermes' : `hermes -p ${profile}`
  return `${hermes} config set browser.use_real_profile true`
}

/**
 * The Bot runs it with its own terminal, which has to be the gateway's computer, and restarts last:
 * the restart drops this chat for a moment.
 */
function request(ask: string, steps: string[]): string {
  const all = [...steps, `Last, run \`${SetupCommands.restart}\`. This chat will drop for a moment and come back.`]
  const numbered = all.map((step, index) => `${index + 1}. ${step}`)
  return [ask, sandboxWarning, ...numbered].join('\n\n')
}

/** Copies text, saying so on the button for two seconds. */
export function CopyButton({ text, label = 'Copy' }: { text: string; label?: string }) {
  const [copied, setCopied] = useState(false)
  useEffect(() => {
    if (!copied) return
    const timer = setTimeout(() => setCopied(false), 2_000)
    return () => clearTimeout(timer)
  }, [copied])
  return (
    <Button
      type="button"
      variant="outline"
      size="sm"
      title={text}
      onClick={() => {
        // The clipboard needs a secure context; on plain http the commands stay selectable instead.
        void navigator.clipboard?.writeText(text).then(() => setCopied(true), () => undefined)
      }}
    >
      {copied ? 'Copied' : label}
    </Button>
  )
}

/** A step: what to do, and its commands, selectable, with Ask a Bot and Copy. */
export function SetupStep({ text, command, message, bots, ask }: { text: string; command: string; message: string; bots: Contact[]; ask: (bot: Contact, message: string) => void }) {
  return (
    <div className="flex flex-col gap-2 px-3.5 py-2.5 text-[13px] text-ink">
      <p>{text}</p>
      <pre className="rounded-lg bg-code-fill p-2.5 font-mono text-[12px] leading-snug whitespace-pre-wrap text-code-ink select-text">{command}</pre>
      <div className="flex gap-2">
        <AskBotMenu message={message} bots={bots} ask={ask} />
        <CopyButton text={command} />
      </div>
    </div>
  )
}

function AskBotMenu({ message, bots, ask }: { message: string; bots: Contact[]; ask: (bot: Contact, message: string) => void }) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button type="button" variant="outline" size="sm" disabled={!bots.length}>
          Ask a Bot
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="bg-floating shadow-float">
        {bots.map((bot) => (
          <DropdownMenuItem key={bot.id} onSelect={() => ask(bot, message)}>
            {bot.name}
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

/** A Bot's Set Up: ask a Bot, or copy the commands. */
export function SetupMenu({ command, message, bots, ask, label }: { command: string; message: string; bots: Contact[]; ask: (bot: Contact, message: string) => void; label: string }) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button type="button" variant="outline" size="xs" aria-label={label}>
          Set Up
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="bg-floating shadow-float">
        <DropdownMenuLabel className="text-[12px] font-normal text-secondary-ink">Ask a Bot</DropdownMenuLabel>
        {bots.map((bot) => (
          <DropdownMenuItem key={bot.id} onSelect={() => ask(bot, message)}>
            {bot.name}
          </DropdownMenuItem>
        ))}
        <DropdownMenuSeparator />
        <DropdownMenuItem onSelect={() => void navigator.clipboard?.writeText(command).catch(() => undefined)}>Copy Commands</DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
