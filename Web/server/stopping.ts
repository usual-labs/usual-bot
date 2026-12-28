import type { ServerType } from '@hono/node-server'
import type { WebSocketServer } from 'ws'
import type { StateStore } from './state.js'

/** How long a save that's under way gets, in the app. */
const savingMs = 500

/**
 * Stops the server. On its own, it says goodbye to each socket and lets a request finish.
 *
 * In Usual Bot Desktop only a save is waited for. The app holds everything while this process ends,
 * for up to two seconds (Electron's `UtilityProcess.kill`), and the sockets run through the app: one
 * still open would wait for an answer that can't come, with the app frozen on screen all that time.
 */
export async function stopServer(options: { server: Pick<ServerType, 'close'>; sockets: WebSocketServer; store: Pick<StateStore, 'saved'>; isDesktop: boolean; exit: () => void }) {
  const { server, sockets, store, isDesktop, exit } = options
  if (isDesktop) {
    await Promise.race([store.saved(), new Promise((resolve) => setTimeout(resolve, savingMs))])
    return exit()
  }
  sockets.clients.forEach((client) => client.close(1001, 'server stopping'))
  server.close(() => exit())
  setTimeout(exit, 3_000).unref()
}
