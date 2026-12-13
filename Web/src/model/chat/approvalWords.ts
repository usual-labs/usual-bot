/**
 * Port of HermesKit/Chat/ApprovalWords.swift: why an approval asks, in plain words, for the Simple
 * view's card, its notification and Waiting on you. A command's `description` is Hermes's label for
 * the pattern it matched (`approval/detection/patterns.py`, such as "recursive delete" or "git force
 * push (rewrites remote history)"): a label this knows reads as what the command does, any other as
 * Hermes wrote it, so a card never hides why it asks. A folder or site request's line is already plain.
 */
import { shortCommand } from '@/model/chat/prompts'

export type ApprovalKind = 'command' | 'folder' | 'site'

export interface ApprovalForWords {
  /** A command unless the gateway says otherwise. */
  kind?: ApprovalKind
  command: string
  description: string
}

/** What `approval` asks for, as its card and the "Waiting on you" rows say it (ApprovalCard.swift's `heading`). */
export function approvalHeading(approval: { kind?: ApprovalKind; readWrite?: boolean }, agentName: string): string {
  switch (approval.kind ?? 'command') {
    case 'folder':
      return approval.readWrite ? `${agentName} wants to read and change a folder` : `${agentName} wants to read a folder`
    case 'site':
      return `${agentName} wants to reach a site`
    default:
      return `${agentName} wants to run a command`
  }
}

export function plainDescription(approval: ApprovalForWords): string {
  if ((approval.kind ?? 'command') !== 'command') return approval.description
  return plainWords(approval.description) ?? approval.description.slice(0, 1).toUpperCase() + approval.description.slice(1)
}

/** What it asks, in the Simple view's notification: no command or path. */
export function plainAsk(approval: ApprovalForWords): string {
  switch (approval.kind ?? 'command') {
    case 'folder':
      return 'Wants to open a folder'
    case 'site':
      return 'Wants to reach a site'
    default:
      return 'Wants to run a command'
  }
}

/** A chat's notification for it: the command in the Advanced view, only what kind of request in the Simple one. */
export function waitingAsk(approval: ApprovalForWords, advanced: boolean, by?: string): string {
  if (advanced) return by ? `${by} wants to run “${shortCommand(approval)}”` : `Wants to run “${shortCommand(approval)}”`
  if (!by) return plainAsk(approval)
  switch (approval.kind ?? 'command') {
    case 'folder':
      return `${by} wants to open a folder`
    case 'site':
      return `${by} wants to reach a site`
    default:
      return `${by} wants to run a command`
  }
}

/** Under the request in Waiting on you: the command in the Advanced view, what it does in the Simple one. */
export function waitingDetail(approval: ApprovalForWords, advanced: boolean): string {
  return advanced ? shortCommand(approval) : plainDescription(approval)
}

/** The first rule whose words are in `label`, so the narrower ones come first: "SQL DELETE" is a database's, not files'. */
export function plainWords(label: string): string | undefined {
  const lower = label.toLowerCase()
  return wordRules.find((rule) => rule.matches.some((match) => lower.includes(match)))?.words
}

const wordRules: Array<{ matches: string[]; words: string }> = [
  { matches: ['sql '], words: 'Deletes data in a database' },
  { matches: ['force push'], words: 'Overwrites code others share' },
  { matches: ['reset --hard'], words: 'Throws away unsaved code changes' },
  { matches: ['git branch'], words: 'Deletes a code branch' },
  { matches: ['hermes update', 'hermes gateway', 'hermes launchd', 'gateway outside', 'hermes/gateway'], words: 'Restarts Hermes, which stops what your Bots are doing' },
  { matches: ['hermes config', 'hermes home', 'hermes session', 'hermes secrets', 'approval settings'], words: 'Changes Hermes’s own files' },
  { matches: ['exfiltration'], words: 'Sends a password file to the internet' },
  { matches: ['credential', 'ssh key', 'metadata endpoint'], words: 'Touches passwords or keys' },
  { matches: ['remote content', 'remote script'], words: 'Runs code from the internet' },
  { matches: ['obfuscation'], words: 'Runs hidden code' },
  { matches: ['reverse shell'], words: 'Lets another computer control this one' },
  { matches: ['fork bomb'], words: 'Could freeze the computer' },
  { matches: ['disk copy'], words: 'Copies a whole disk' },
  {
    matches: ['format filesystem', 'format drive', 'format-volume', 'wipe disk', 'partitioning', 'block device', 'shadow copies', 'delete backups', 'free space'],
    words: 'Erases a disk or its backups'
  },
  { matches: ['registry', 'system config', 'system file', 'boot configuration', 'system service', 'stop service', 'service (sc)'], words: 'Changes system settings' },
  { matches: ['project env'], words: 'Overwrites a project’s settings' },
  { matches: ['chmod +x'], words: 'Runs a new script' },
  { matches: ['permissions', 'chown', 'acls', 'everyone access', 'writable'], words: 'Changes who can open files' },
  { matches: ['docker', 'podman'], words: 'Controls containers' },
  { matches: ['kill', 'stop-process'], words: 'Stops running programs' },
  { matches: ['uninstall'], words: 'Uninstalls software' },
  { matches: ['sudo'], words: 'Runs as administrator' },
  { matches: ['delete', ' rm', 'git clean'], words: 'Deletes files' },
  { matches: ['overwrite', 'in-place edit', 'copy/move', 'create a file', 'link a file'], words: 'Changes important files' },
  { matches: ['execution', 'execute', 'heredoc'], words: 'Runs a script' }
]
