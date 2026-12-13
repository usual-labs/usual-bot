/**
 * Port of HermesKit/Chat/TerminalBackend.swift: where a Bot's commands run, as `session.info`
 * reports it (`terminal_backend`): `local` on the gateway's own computer, or a sandbox such as
 * `docker`, `ssh` or `modal`. Older gateways don't say.
 */
import { field, nonBlank, str } from '@/gateway/json'

/** From a `session.info` payload, or the `info` a resume or create returns, lowercased; undefined when it doesn't say. */
export function terminalBackendOf(info: unknown): string | undefined {
  return nonBlank(str(field(info, 'terminal_backend')))?.toLowerCase()
}

/** As people know it: Docker, SSH, Modal. */
export function terminalBackendName(name: string): string {
  if (name === 'ssh') return 'SSH'
  if (name === 'managed_modal' || name === 'modal') return 'Modal'
  return name.charAt(0).toUpperCase() + name.slice(1)
}

/** Only a terminal on the gateway's computer can run `hermes` and change its files. */
export function isLocalTerminal(name: string): boolean {
  return name === 'local'
}
