/**
 * Port of HermesKit/Diagnostics/ReportRedaction.swift: what a problem report may say about the
 * page's own records. It keeps what's known to be safe and leaves out everything else: a field it
 * doesn't know, or a value that doesn't look like a number, a flag or one of the app's own words,
 * goes, even when it might have been harmless. The lists are the Mac's, so a line kept there is
 * kept here.
 */
import { isTailnet } from '@/gateway/errors'
import { isDesktop } from '@/lib/desktop'

/** Timings, sizes, counts, outcomes and the app's own words for states. `chat`, `device` and `id` stay out, as does any field not listed. */
const keptFields = new Set([
  'ms', 'since_launch_ms', 'since_submit_ms', 'since_changed_ms', 'since_foreground_ms', 'since_start_ms',
  'offline_ms', 'retry_ms', 'quiet_ms', 'open_ms', 'attempt', 'bytes', 'sent_bytes', 'chars', 'chats',
  'waiting', 'failing', 'interfaces', 'method', 'kind', 'status', 'origin', 'dialect', 'link', 'reason',
  'error', 'outcome', 'action', 'via', 'known', 'catch_up', 'shown', 'unread', 'fresh', 'loaded',
  'foreground', 'reused', 'active', 'first', 'moved', 'expensive', 'constrained', 'version', 'build'
])

/** The first word of every line the apps log. A line under a new word stays out until it's listed here. */
const keptEvents = new Set([
  'app', 'cache', 'chat', 'connect', 'frame', 'glance', 'launch', 'link', 'live_activity', 'mac', 'media',
  'network', 'notification', 'presence', 'push', 'read', 'resume', 'roster', 'rpc', 'socket', 'stt', 'tts',
  'turn', 'upload'
])

/** The first word of the gateway's calls (`session.history`). */
export const keptMethods = new Set([
  'agent', 'apps', 'approval', 'bot_delivery', 'browser', 'clarify', 'client', 'commands', 'config',
  'connection', 'connectors', 'cron', 'display', 'gateway', 'groups', 'image', 'mcp', 'message', 'model',
  'models', 'plugins', 'process', 'profiles', 'prompt', 'secret', 'session', 'sessions', 'setup', 'skills',
  'slash', 'sudo', 'terminal', 'tools', 'usage', 'vault', 'voice'
])

/** Words a line ends with on their own. */
const keptWords = new Set(['ok', 'error', 'none', 'changed', 'unchanged', 'conflict'])

/** `connect.socket`, `session.history`: up to three lowercase words between dots, the first one of `known`. A host name looks the same but for its first word. */
export function isDotted(text: string, known: Set<string>): boolean {
  const words = text.split('.')
  if (words.length < 1 || words.length > 3 || text.length > 48 || !known.has(words[0]!)) return false
  return words.every((word) => /^[a-z_]+$/.test(word))
}

/** A number, a flag or one of the app's words: letters, digits, `.`, `-` and `_`, short, and not an address. */
export function isPlain(value: string): boolean {
  if (value.length < 1 || value.length > 32 || !/^[A-Za-z0-9._-]+$/.test(value)) return false
  const pieces = value.split('.')
  if (pieces.length === 1) return true
  // With dots, only a version or a decimal: words with dots may be a host, and four numbers with dots are an IPv4 address.
  return pieces.length < 4 && pieces.every((piece) => /^\d+$/.test(piece))
}

/** A trace line as a report may show it, or `null` to leave it out. */
export function traceLine(line: string): string | null {
  const parts = line.split(' ').filter(Boolean)
  const name = parts[0]
  if (!name || !isDotted(name, keptEvents)) return null
  const kept = [name]
  for (const part of parts.slice(1)) {
    const equals = part.indexOf('=')
    if (equals < 0) {
      if (keptWords.has(part)) kept.push(part)
      continue
    }
    const key = part.slice(0, equals)
    const value = part.slice(equals + 1)
    // A method is dotted words (`session.history`), which `isPlain` turns down as a host.
    const allowed = key === 'method' ? isDotted(value, keptMethods) : isPlain(value)
    if (keptFields.has(key) && allowed) kept.push(`${key}=${value}`)
  }
  return kept.join(' ')
}

/** A home network's or this machine's name or number, for what kind of address a report says. Not a security check: our server makes that (`server/address.ts`). */
function isLocalHost(host: string): boolean {
  if (host.includes(':')) return /^(fc|fd|fe80)/.test(host)
  if (/\.(local|lan|home\.arpa|internal)$/.test(host) || !host.includes('.')) return true
  const octets = /^(\d+)\.(\d+)\.\d+\.\d+$/.exec(host)
  if (!octets) return false
  const [a, b] = [Number(octets[1]), Number(octets[2])]
  return a === 10 || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || (a === 169 && b === 254)
}

/**
 * Where the gateway is, without saying where: what kind of address, and how our server reaches it.
 * A public address shows as `hermes.example.com`. "This device" on the web is the machine our
 * server runs on, which is what dials it.
 */
export function addressKind(address: string): string {
  let url: URL
  try {
    url = new URL(address)
  } catch {
    return 'an address Usual Bot couldn’t read'
  }
  const scheme = url.protocol === 'https:' ? 'https' : 'http'
  const host = url.hostname.replace(/^\[|\]$/g, '').toLowerCase()
  if (isTailnet(address)) return `a Tailscale address, over ${scheme}`
  if (host === 'localhost' || host.endsWith('.localhost') || host === '::1' || host.startsWith('127.')) return `${isDesktop ? 'this Mac' : 'the Usual Bot server’s own machine'}, over ${scheme}`
  if (isLocalHost(host)) return `a local network address, over ${scheme}`
  return `hermes.example.com (a public address, not the real one), over ${scheme}`
}
