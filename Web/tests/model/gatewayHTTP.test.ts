/** What a call to the gateway says when it fails (gateway/http.ts). */
import { afterEach, expect, it, vi } from 'vitest'
import { errorWords } from '@/gateway/errors'
import { gatewayHTTP } from '@/gateway/http'

afterEach(() => vi.unstubAllGlobals())

const failure = (answer: () => Promise<Response>) => {
  vi.stubGlobal('fetch', answer)
  return gatewayHTTP('gw')('/api/status').catch((error: unknown) => error)
}

it('says our server is gone only when it never answered', async () => {
  expect(await failure(() => Promise.reject(new TypeError('Failed to fetch')))).toMatchObject({ code: 'offline', message: errorWords.serverUnreachable })
})

it('says the connection closed when an answer breaks off', async () => {
  const cut = new ReadableStream({ start: (stream) => stream.error(new TypeError('network error')) })
  expect(await failure(async () => new Response(cut))).toMatchObject({ status: 0, code: 'offline', message: errorWords.disconnected })
})
