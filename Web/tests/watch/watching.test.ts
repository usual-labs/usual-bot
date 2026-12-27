// @vitest-environment jsdom
/** Each window with a gateway connection logs its sockets: a Bot's live picture is one, in a window of its own. */
import { inWindow } from '../page/desktopBridge'
import { afterEach, expect, it } from 'vitest'
import { startWatching } from '@/features/trials/watching'
import { desktopTrials } from '@/lib/desktop'
import { onWatch } from '@/model/watch/watch'

const Real = window.WebSocket
afterEach(() => {
  window.WebSocket = Real
  inWindow('main')
})

it.each(['main', 'chat', 'computer', 'browser'] as const)('logs the sockets of a %s window', async (kind) => {
  inWindow(kind)
  const shapes: unknown[] = []
  const stop = onWatch((line) => line.event === 'socket.closed' && shapes.push(line.fields.what))
  startWatching(desktopTrials!)
  // Nothing listens there: only that it was seen matters.
  const socket = new WebSocket(`${location.origin.replace('http', 'ws')}/api/gateways/one/socket?path=%2Fapi%2Fdisplay%2Fws`)
  const closed = new Promise((resolve) => socket.addEventListener('close', resolve))
  socket.close()
  await closed
  stop()
  expect(shapes).toEqual(['socket.display.ws'])
})
