// @vitest-environment jsdom
import { afterEach, expect, it } from 'vitest'
import { watchSockets } from '@/model/watch/pageWatch'
import { onWatch } from '@/model/watch/watch'

const stops: Array<() => void> = []
afterEach(() => stops.splice(0).forEach((stop) => stop()))

it('leaves a socket as the browser made it, as a Bot’s screen looks for its parts', async () => {
  const lines: string[] = []
  stops.push(onWatch((line) => lines.push(line.event)), watchSockets())
  // Nothing listens there: only the socket itself matters.
  const socket = new WebSocket('ws://127.0.0.1:9/api/gateways/one/socket?path=%2Fapi%2Fdisplay%2Fws')
  const closed = new Promise((resolve) => socket.addEventListener('close', resolve))
  expect(socket).toBeInstanceOf(WebSocket)
  // noVNC's own check, which refuses a subclass: its parts are one step further up.
  const path = '../../node_modules/@novnc/novnc/core/websock.js'
  const { default: Websock } = (await import(/* @vite-ignore */ path)) as { default: new () => { attach(socket: WebSocket): void } }
  expect(() => new Websock().attach(socket)).not.toThrow()
  socket.close()
  await closed
  expect(lines).toContain('socket.closed')
})
