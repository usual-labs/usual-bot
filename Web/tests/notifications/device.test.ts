/** Port of HermesKitTests/PushSettingsTests.swift for a browser: choices, and signing up with the plugin. */
import { describe, expect, it } from 'vitest'
import { GatewayHTTPFailure, type GatewayHTTP } from '@/gateway/http'
import { memoryStore, NotificationChoices } from '@/model/notifications/choices'
import { forgetBrowser, PushDevice, subscribeProblem } from '@/model/notifications/PushDevice'
import { deviceNameFrom, isAppleMobile, keyBytes, pushScope, type Permission, type PushPlatform, type PushSupport } from '@/model/notifications/platform'
import { PluginStatus } from '@/model/plugin'

const base = '/api/plugins/usual-bot'
const subscription = { endpoint: 'https://push.example.com/send/abc', keys: { p256dh: 'BPublicKey', auth: 'authSecret' } }

type FakePlatform = PushPlatform & { calls: string[]; supportNow: PushSupport; permissionNow: Permission }

function fakePlatform(): FakePlatform {
  const platform: FakePlatform = {
    calls: [],
    supportNow: 'ready',
    permissionNow: 'granted',
    support: () => platform.supportNow,
    permission: () => platform.permissionNow,
    requestPermission: async () => {
      platform.calls.push('ask')
      platform.permissionNow = 'granted'
      return platform.permissionNow
    },
    subscribe: async (gatewayId: string, deviceId: string, key: string) => {
      platform.calls.push(`subscribe ${gatewayId} ${deviceId} ${key}`)
      return { ...subscription, expirationTime: null }
    },
    unsubscribe: async (gatewayId: string) => {
      platform.calls.push(`unsubscribe ${gatewayId}`)
    },
    deviceName: () => 'Chrome on Mac'
  }
  return platform
}

/** The plugin's routes, keeping every body sent; `answers` overrides one. */
function gateway(version = '0.17.0', answers: Record<string, (body: unknown) => unknown> = {}) {
  const sent: Array<{ key: string; body: unknown }> = []
  const devices: Array<Record<string, unknown>> = []
  const routes: Record<string, (body: unknown) => unknown> = {
    [`GET ${base}/settings`]: () => ({ devices, version }),
    [`GET ${base}/web-push`]: () => ({ key: 'BGatewayKey' }),
    ...answers
  }
  const http: GatewayHTTP = async <T,>(path: string, init: { method?: string; body?: unknown } = {}) => {
    const key = `${init.method ?? 'GET'} ${path}`
    sent.push({ key, body: init.body })
    const route = routes[key] ?? (key.startsWith(`PUT ${base}/devices/`) || key.startsWith(`DELETE ${base}/devices/`) || key === `POST ${base}/test` ? () => ({}) : null)
    if (!route) throw new GatewayHTTPFailure(404, 'Not found', { detail: 'Not Found' })
    return route(init.body) as T
  }
  return { http, sent, devices, routes }
}

async function setUp(version = '0.17.0', answers: Record<string, (body: unknown) => unknown> = {}) {
  const server = gateway(version, answers)
  const plugin = new PluginStatus()
  await plugin.refresh(server.http)
  const choices = new NotificationChoices(memoryStore())
  const platform = fakePlatform()
  const device = new PushDevice({ gatewayId: 'gw', plugin, http: () => server.http, choices, platform })
  return { server, plugin, choices, platform, device }
}

describe('NotificationChoices', () => {
  it('starts with every alert on and Always off, as the plugin does', () => {
    const choices = new NotificationChoices(memoryStore())
    expect(choices.device('gw')).toEqual({ message: true, needs_you: true, previews: true, sound: true, always: false, muted: [] })
    expect(choices.anyEnabled).toBe(true)
  })

  it('makes a device ID once per browser and gateway', () => {
    const choices = new NotificationChoices(memoryStore())
    expect(choices.knownDeviceId('gw')).toBeNull()
    const id = choices.deviceId('gw')
    expect(id).toMatch(/^[0-9a-f-]{36}$/)
    expect(choices.deviceId('gw')).toBe(id)
    expect(choices.deviceId('other')).not.toBe(id)
  })

  it('shares one switch between background tasks and goals', () => {
    const choices = new NotificationChoices(memoryStore())
    choices.set('tasks', false)
    expect(choices.isWanted('taskFinished')).toBe(false)
    expect(choices.isWanted('goalEnded')).toBe(false)
    expect(choices.isWanted('message')).toBe(true)
    choices.set('messages', false)
    choices.set('needsYou', false)
    expect(choices.anyEnabled).toBe(false)
  })

  it('keeps muted chats per gateway, follows a renamed Bot and forgets on sign-out', () => {
    const choices = new NotificationChoices(memoryStore())
    choices.setMuted('gw', 'forge', true)
    choices.setMuted('gw', 'room:abc', true)
    choices.setMuted('other', 'scribe', true)
    expect(choices.device('gw').muted).toEqual(['forge', 'room:abc'])
    choices.moveMuted('gw', 'forge', 'anvil')
    expect([...choices.muted('gw')].sort()).toEqual(['anvil', 'room:abc'])
    choices.deviceId('gw')
    choices.setNotifies('gw', false)
    choices.wipeGateway('gw')
    expect(choices.muted('gw').size).toBe(0)
    expect(choices.knownDeviceId('gw')).toBeNull()
    expect(choices.notifies('gw')).toBe(true)
    expect([...choices.muted('other')]).toEqual(['scribe'])
  })
})

describe('PushDevice', () => {
  it('counts on push only when the plugin would push here: in use, no Mac or iPhone, or Always', async () => {
    const { server, plugin, choices, device } = await setUp()
    await device.refresh()
    expect(device.pushesNow(false)).toBe(true)
    server.devices.push({ id: 'iphone', platform: 'ios' })
    await plugin.refresh(server.http)
    expect(device.pushesNow(true)).toBe(true)
    // An open tab you aren't using: the plugin pushes to the iPhone only, so the page alerts itself.
    expect(device.pushesNow(false)).toBe(false)
    choices.set('always', true)
    expect(device.pushesNow(false)).toBe(true)
  })

  it('signs this browser up with its subscription, name, gateway and choices', async () => {
    const { server, choices, platform, device } = await setUp()
    choices.setMuted('gw', 'forge', true)
    await device.refresh()
    expect(device.status).toBe('connected')
    expect(device.isActive).toBe(true)
    expect(platform.calls).toEqual([`subscribe gw ${device.deviceId} BGatewayKey`])
    const put = server.sent.find((call) => call.key === `PUT ${base}/devices/${device.deviceId}`)
    expect(put?.body).toEqual({
      platform: 'web',
      name: 'Chrome on Mac',
      gateway: 'gw',
      subscription,
      message: true,
      needs_you: true,
      previews: true,
      sound: true,
      always: false,
      muted: ['forge']
    })
  })

  it('signs up again on every load, with the same device ID', async () => {
    const { server, device } = await setUp()
    await device.refresh()
    await device.refresh()
    const puts = server.sent.filter((call) => call.key === `PUT ${base}/devices/${device.deviceId}`)
    expect(puts).toHaveLength(2)
  })

  it('doesn’t sign up again when the plugin is read again a moment later and lists it', async () => {
    const { server, plugin, device } = await setUp()
    await device.refresh()
    server.devices.push({ id: device.deviceId, platform: 'web' })
    await plugin.refresh(server.http)
    await device.refresh()
    expect(server.sent.filter((call) => call.key.startsWith('PUT'))).toHaveLength(1)
  })

  it('sends a changed choice once, without the subscription', async () => {
    const { server, choices, device } = await setUp()
    await device.refresh()
    server.sent.length = 0
    choices.set('always', true)
    await Promise.all([device.saveChoices(), device.saveChoices()])
    await device.saveChoices()
    expect(server.sent).toEqual([{ key: `PUT ${base}/devices/${device.deviceId}`, body: { message: true, needs_you: true, previews: true, sound: true, always: true, muted: [] } }])
  })

  it('sends a choice again after the gateway didn’t take it', async () => {
    let fail = true
    const { server, choices, device } = await setUp()
    await device.refresh()
    server.routes[`PUT ${base}/devices/${device.deviceId}`] = () => {
      if (fail) throw new GatewayHTTPFailure(502, 'Bad gateway', { detail: 'down' })
      return {}
    }
    choices.set('sound', false)
    await expect(device.saveChoices()).rejects.toBeInstanceOf(GatewayHTTPFailure)
    fail = false
    server.sent.length = 0
    await device.saveChoices()
    expect(server.sent).toHaveLength(1)
  })

  it('sends nothing before it signed up', async () => {
    const { server, choices, platform, device } = await setUp()
    platform.permissionNow = 'default'
    await device.refresh()
    expect(device.status).toBe('askPermission')
    choices.set('previews', false)
    await device.saveChoices()
    expect(server.sent.some((call) => call.key.startsWith('PUT'))).toBe(false)
    await device.enable()
    expect(platform.calls[0]).toBe('ask')
    expect(device.status).toBe('connected')
  })

  it('says when the plugin is missing or older than 0.17.0', async () => {
    const old = await setUp('0.16.4')
    await old.device.refresh()
    expect(old.device.status).toBe('oldPlugin')
    expect(old.platform.calls).toEqual([])

    const missing = gateway()
    delete missing.routes[`GET ${base}/settings`]
    const plugin = new PluginStatus()
    await plugin.refresh(missing.http)
    const device = new PushDevice({ gatewayId: 'gw', plugin, http: () => missing.http, choices: new NotificationChoices(memoryStore()), platform: fakePlatform() })
    await device.refresh()
    expect(device.status).toBe('noPlugin')
  })

  it('takes a plugin without the Web Push route as an old one', async () => {
    const { server, device } = await setUp()
    delete server.routes[`GET ${base}/web-push`]
    await device.refresh()
    expect(device.status).toBe('oldPlugin')
  })

  it('says why a browser can’t take push, or is blocked', async () => {
    const { platform, device } = await setUp()
    platform.supportNow = 'insecure'
    await device.refresh()
    expect(device.status).toBe('unavailable')
    expect(device.support).toBe('insecure')
    platform.supportNow = 'ready'
    platform.permissionNow = 'denied'
    await device.refresh()
    expect(device.status).toBe('blocked')
  })

  it('says what a refused subscription means', async () => {
    const { device, platform } = await setUp()
    platform.subscribe = async () => {
      throw Object.assign(new Error('Registration failed - push service error'), { name: 'AbortError' })
    }
    await device.refresh()
    expect(device.status).toBe('notAdded')
    expect(device.problem).toMatch(/push service didn’t answer/)
    expect(subscribeProblem(Object.assign(new Error('no'), { name: 'NotAllowedError' }))).toMatch(/didn’t allow notifications/)
  })

  it('takes this browser off the gateway when turned off, and back on', async () => {
    const { server, plugin, platform, device } = await setUp()
    await device.refresh()
    server.devices.push({ id: device.deviceId, platform: 'web' })
    await plugin.refresh(server.http)
    server.sent.length = 0
    // Settings turns it off, and the center looks again as the choice changes: one DELETE.
    await Promise.all([device.turnOff(), device.refresh()])
    expect(device.status).toBe('off')
    expect(server.sent.map((call) => call.key)).toEqual([`DELETE ${base}/devices/${device.deviceId}`])
    expect(platform.calls.at(-1)).toBe('unsubscribe gw')
    await device.turnOn()
    expect(device.status).toBe('connected')
  })

  it('takes this browser off when turned off right after signing up, before the plugin is read again', async () => {
    const { server, platform, device } = await setUp()
    await device.refresh()
    // The plugin's list, read before this browser signed up, doesn't have it.
    server.sent.length = 0
    await device.turnOff()
    expect(device.status).toBe('off')
    expect(server.sent.map((call) => call.key)).toEqual([`DELETE ${base}/devices/${device.deviceId}`])
    expect(platform.calls.at(-1)).toBe('unsubscribe gw')
  })

  it('signs up again when the test finds the gateway forgot this browser', async () => {
    const { server, device } = await setUp('0.17.0', {
      [`POST ${base}/test`]: () => {
        throw new GatewayHTTPFailure(404, 'Not found', { detail: 'Unknown device' })
      }
    })
    await device.refresh()
    server.sent.length = 0
    await expect(device.sendTest()).rejects.toBeInstanceOf(GatewayHTTPFailure)
    await new Promise((resolve) => setTimeout(resolve, 0))
    expect(server.sent.map((call) => call.key)).toContain(`PUT ${base}/devices/${device.deviceId}`)
  })

  it('shows the demo as signed up, sending nothing', async () => {
    const { server, device } = await setUp()
    device.showDemo()
    server.sent.length = 0
    await device.refresh()
    await device.sendTest()
    expect(device.status).toBe('connected')
    expect(server.sent).toEqual([])
  })

  it('shows the demo’s older plugin, and connected once it’s updated', async () => {
    const { plugin, device } = await setUp()
    plugin.showDemo(true)
    device.showDemo()
    expect(device.status).toBe('oldPlugin')
    plugin.showDemo(false)
    await device.refresh()
    expect(device.status).toBe('connected')
  })
})

describe('forgetBrowser', () => {
  it('removes the device, ends the subscription and forgets the gateway', async () => {
    const server = gateway()
    const choices = new NotificationChoices(memoryStore())
    const platform = fakePlatform()
    const id = choices.deviceId('gw')
    choices.setMuted('gw', 'forge', true)
    await forgetBrowser('gw', server.http, choices, platform)
    expect(server.sent.map((call) => call.key)).toEqual([`DELETE ${base}/devices/${id}`])
    expect(platform.calls).toEqual(['unsubscribe gw'])
    expect(choices.knownDeviceId('gw')).toBeNull()
    expect(choices.muted('gw').size).toBe(0)
  })

  it('doesn’t wait long for a gateway that doesn’t answer', async () => {
    const choices = new NotificationChoices(memoryStore())
    choices.deviceId('gw')
    const platform = fakePlatform()
    const silent: GatewayHTTP = () => new Promise(() => undefined)
    await forgetBrowser('gw', silent, choices, platform, 10)
    expect(platform.calls).toEqual(['unsubscribe gw'])
    expect(choices.knownDeviceId('gw')).toBeNull()
  })
})

describe('platform', () => {
  it('names the browser as the plugin lists it', () => {
    const chromeMac = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36'
    const safariPhone = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1'
    const safariPad = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Safari/605.1.15'
    const firefoxLinux = 'Mozilla/5.0 (X11; Linux x86_64; rv:133.0) Gecko/20100101 Firefox/133.0'
    const edgeWindows = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36 Edg/131.0.0.0'
    expect(deviceNameFrom(chromeMac)).toBe('Chrome on Mac')
    expect(deviceNameFrom(safariPhone)).toBe('Safari on iPhone')
    expect(deviceNameFrom(safariPad, 5)).toBe('Safari on iPad')
    expect(deviceNameFrom(firefoxLinux)).toBe('Firefox on Linux')
    expect(deviceNameFrom(edgeWindows)).toBe('Edge on Windows')
    expect(isAppleMobile(safariPad, 5)).toBe(true)
    expect(isAppleMobile(safariPad, 0)).toBe(false)
  })

  it('gives each gateway and device a scope of its own', () => {
    expect(pushScope('gw 1', 'abc')).toBe('/push/gw%201/abc/')
  })

  it('reads the gateway’s key as browsers give it', () => {
    const bytes = keyBytes('BAEC_-8')
    expect([...bytes]).toEqual([4, 1, 2, 255, 239])
  })
})
