/** The Mac app from before 0.24.0 leaves the gateway's list once this one connects from the same Mac. */
import { describe, expect, it } from 'vitest'
import type { GatewayHTTP } from '@/gateway/http'
import { forgetOldMac } from '@/model/notifications/device'

async function removed(devices: Array<Record<string, unknown>>, name: string | null, fails = false) {
  const asked: string[] = []
  const http = (async (path: string, options?: { method?: string }) => {
    asked.push(`${options?.method} ${path}`)
    if (fails) throw new Error('offline')
  }) as unknown as GatewayHTTP
  await forgetOldMac({ path: '/api/plugins/usual-bot', settings: { devices } }, http, async () => name)
  return asked
}

const list = [
  { id: 'old', platform: 'mac', name: 'Studio' },
  { id: 'older', platform: 'mac', name: 'Studio' },
  { id: 'other', platform: 'mac', name: 'Laptop' },
  { id: 'phone', platform: 'iphone', name: 'Studio' }
]

describe('the Mac app this one replaced', () => {
  it('goes off the list, but not another Mac or an iPhone', async () => {
    expect(await removed(list, 'Studio')).toEqual(['DELETE /api/plugins/usual-bot/devices/old', 'DELETE /api/plugins/usual-bot/devices/older'])
  })

  it('stays when this Mac can’t say its name', async () => {
    expect(await removed(list, null)).toEqual([])
    expect(await removed([{ id: 'nameless', platform: 'mac' }], null)).toEqual([])
  })

  it('is tried one by one, whatever fails', async () => {
    expect(await removed(list, 'Studio', true)).toHaveLength(2)
  })
})
