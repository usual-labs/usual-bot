/**
 * What a Bot is asked when its computer or browser isn't set up and you press the button for it. The message
 * goes in that Bot's own box, for you to send: the Bot reads the guide, explains, and asks before it changes
 * anything (decisions.md › Setting up a Bot's computer or browser).
 */
import type { Contact } from '@/model/contact'
import type { GatewayModel } from '@/model/gateway/GatewayModel'
import type { MediaHub } from '@/model/screen/mediaHub'

export type BotMachine = 'computer' | 'browser'

/** The branch the guides are read from: `main`, or yours while you try a change to them (`USUALBOT_GUIDES`). */
const branch = (typeof __GUIDES_BRANCH__ === 'string' && __GUIDES_BRANCH__) || 'main'

/** As plain text, which every Bot can read without a browser. */
export const guideURL = (machine: BotMachine) => `https://raw.githubusercontent.com/usual-labs/usual-bot/${branch}/docs/bots/${machine}.md`

export function setUpMessage(machine: BotMachine): string {
  return [
    `What is your ${machine}, and what could you do with it for me?`,
    `Read this guide first, then explain it in plain words, with a few examples that fit me: ${guideURL(machine)}`,
    'Don’t set anything up yet. At the end, ask me if I want it.'
  ].join('\n\n')
}

/** Whether `contact` has one to open; `null` until the gateway says. */
function isSetUp(hub: MediaHub, gateway: GatewayModel, contact: Contact, machine: BotMachine): boolean | null {
  return machine === 'computer' ? hub.screen(gateway, contact).isSetUp : hub.browser(gateway, contact).isSetUp
}

/**
 * What a press on the button does: `open` it, or `ask` the Bot about it. What's known decides at once, and only
 * a gateway that hasn't said yet is waited for. Unknown opens, where the view says what's wrong.
 */
export async function pressed(hub: MediaHub, gateway: GatewayModel, contact: Contact, machine: BotMachine): Promise<'open' | 'ask'> {
  if (isSetUp(hub, gateway, contact, machine) === null) await (machine === 'computer' ? hub.screen(gateway, contact) : hub.browser(gateway, contact)).refresh()
  return isSetUp(hub, gateway, contact, machine) === false ? 'ask' : 'open'
}

/**
 * Asks what's there ahead of a press: as a chat opens, as the gateway comes back and as each reply ends, as the
 * Bot may have set one up in it. While a reply runs, only what isn't known yet.
 */
export function askAhead(isRunning: boolean, ...machines: Array<{ isSetUp: boolean | null; refresh: () => Promise<void> } | null>) {
  for (const machine of machines) if (machine && (!isRunning || machine.isSetUp === null)) void machine.refresh()
}

/** Puts the message in the Bot's box, after anything typed there; once, however often you press. */
export function draftSetUp(gateway: GatewayModel, contact: Contact, machine: BotMachine) {
  const message = setUpMessage(machine)
  if (!gateway.drafts.text(contact.id).includes(message)) gateway.drafts.append(contact.id, message)
}
