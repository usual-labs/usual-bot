/** Setting up a Bot's computer or browser: what a press does, and the message it writes. */
import { existsSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import type { Contact } from '@/model/contact'
import type { GatewayModel } from '@/model/gateway/GatewayModel'
import type { MediaHub } from '@/model/screen/mediaHub'
import { askAhead, guideURL, pressed, setUpMessage } from '@/model/screen/setUpAsk'

/** A Bot's computer that says `before`, and `after` once asked again. */
function hub(before: boolean | null, after: boolean | null) {
  const machine = { isSetUp: before, asks: 0, refresh: async () => void ((machine.isSetUp = after), machine.asks++) }
  return { machine, hub: { screen: () => machine, browser: () => machine } as unknown as MediaHub }
}
const press = (of: MediaHub) => pressed(of, {} as GatewayModel, {} as Contact, 'computer')

describe('a press on Computer or Browser', () => {
  it('opens one that’s set up, without asking the gateway again', async () => {
    const it = hub(true, true)
    expect(await press(it.hub)).toBe('open')
    expect(it.machine.asks).toBe(0)
  })

  it('asks the Bot at once when it’s known not to be there', async () => {
    const it = hub(false, false)
    expect(await press(it.hub)).toBe('ask')
    expect(it.machine.asks).toBe(0)
  })

  it('opens one the Bot set up in its last reply', async () => {
    const it = hub(false, true)
    askAhead(true, it.machine, null)
    expect(it.machine.asks).toBe(0)
    askAhead(false, it.machine, null)
    expect(await press(it.hub)).toBe('open')
  })

  it('waits for a gateway that hasn’t said', async () => expect(await press(hub(null, false).hub)).toBe('ask'))
  it('opens when the gateway doesn’t say, where the view says what’s wrong', async () => expect(await press(hub(null, null).hub)).toBe('open'))
})

describe('the message', () => {
  it('names a guide that’s in this repository, on main', () => {
    for (const machine of ['computer', 'browser'] as const) {
      expect(setUpMessage(machine)).toContain(guideURL(machine))
      const path = guideURL(machine).split('/usual-labs/usual-bot/main/')[1]
      expect(existsSync(new URL(`../../../${path}`, import.meta.url))).toBe(true)
    }
  })

  it('asks for no changes yet', () => expect(setUpMessage('browser')).toContain('Don’t set anything up yet'))
})
