/*
 * Usual Bot's service worker: Web Push from the usual-bot plugin, and the installable app.
 *
 * The same file runs in two kinds of registration (src/model/notifications/platform.ts):
 * - `/`, the app: keeps the page and its files so the app starts without a network, and shows the
 *   page's own notifications.
 * - `/push/<gateway>/<device>/`, one per gateway: holds that gateway's push subscription (each
 *   gateway signs with its own key, and a registration holds one) and shows what it pushes.
 *
 * What a push carries is in Integrations/usual-bot/README.md › What a browser is sent. Plain
 * JavaScript, no build step: the page's bundle can't be imported here. tests/notifications runs it.
 */
'use strict'

const STATE_CACHE = 'usualbot-state'
const STATE_URL = '/__usualbot/state'
// Each gateway's Bots as the page drew them, by contact ID (src/model/notifications/pictures.ts).
const PICTURES_URL = '/__usualbot/pictures/'
const APP_CACHE = 'usualbot-app-v1'
// Hashed files from older builds pile up; the oldest go past this many.
const APP_CACHE_LIMIT = 150
const APP_FILES = ['/manifest.webmanifest', '/icon-192.png', '/icon-512.png']
// An answer picked on a notification while no tab was open, for the tab opened to give it.
const ANSWER_URL = '/__usualbot/answer'
// A question's choices show as buttons only this many or fewer, each cut to this length
// (src/model/notifications/answers.ts, NotificationActions.swift).
const MAX_CHOICES = 4
const MAX_CHOICE_LENGTH = 40
// What another app shared to the installed app (the manifest's `share_target`), for the page to take
// (src/model/share/shared.ts).
const SHARE_CACHE = 'usualbot-share'
const SHARE_URL = '/__usualbot/shared'

/** `{gateway, device}` from a push registration's scope; empty for the app's own. */
function scopeParts(scope) {
  const match = /\/push\/([^/]+)\/([^/]+)\/$/.exec(new URL(scope).pathname)
  return match ? { gateway: decodeURIComponent(match[1]), device: decodeURIComponent(match[2]) } : {}
}

/** The page's address for a chat (src/features/shell/routes.ts): a room is `room:<id>`. */
function chatPath(gateway, chat) {
  if (!gateway) return '/'
  const base = '/g/' + encodeURIComponent(gateway)
  if (!chat) return base
  if (chat.startsWith('room:')) return base + '/r/' + encodeURIComponent(chat.slice(5))
  return base + '/c/' + encodeURIComponent(chat)
}

/** The gateway and chat a page's address shows, or null. */
function chatOf(url) {
  const parts = new URL(url).pathname.split('/').filter(Boolean).map(decodeURIComponent)
  if (parts[0] !== 'g' || !parts[1] || !parts[3]) return null
  if (parts[2] === 'c') return { gateway: parts[1], chat: parts[3] }
  if (parts[2] === 'r') return { gateway: parts[1], chat: 'room:' + parts[3] }
  return null
}

/** The gateway a page's address is on, or null (`/g/<gateway>/…`). */
function gatewayOf(url) {
  const parts = new URL(url).pathname.split('/').filter(Boolean)
  return parts[0] === 'g' && parts[1] ? decodeURIComponent(parts[1]) : null
}

/** How many buttons this browser's notifications show: Chromium 2, Safari and Firefox none. */
function maxActions() {
  return typeof Notification !== 'undefined' && Notification.maxActions > 0 ? Notification.maxActions : 0
}

/** A choice as its button shows it: one line, cut with "…" when long. */
function choiceTitle(choice) {
  const line = Array.from(String(choice).split(/\r\n|\r|\n/).join(' '))
  return line.length <= MAX_CHOICE_LENGTH ? line.join('') : line.slice(0, MAX_CHOICE_LENGTH - 1).join('') + '…'
}

/**
 * The buttons a notification asking `ask` shows (`actionsFor` in answers.ts is the page's copy):
 * Allow Once and Don't Allow, or a question's choices. A question shows all its choices or none,
 * so a button never hides that there were others. Browsers have no typed reply on a notification.
 */
function actionsFor(ask, max) {
  if (!ask || !max) return []
  if (ask.kind === 'approval') {
    const deny = { action: 'deny', title: 'Don’t Allow' }
    return (ask.allows_once ? [{ action: 'allow', title: 'Allow Once' }, deny] : [deny]).slice(0, max)
  }
  const choices = ask.kind === 'question' && Array.isArray(ask.choices) ? ask.choices : []
  if (!choices.length || choices.length > Math.min(max, MAX_CHOICES)) return []
  return choices.map((choice, index) => ({ action: 'choice.' + index, title: choiceTitle(choice) }))
}

/** The answer an action on a notification carrying `data` gives, or null for one that only opens the chat (`NotificationResponse`). */
function responseFor(action, data) {
  if (!action || !data || !data.chat || !data.prompt || !data.ask) return null
  const ask = data.ask
  if (ask.kind === 'approval' && (action === 'allow' || action === 'deny')) return { kind: 'approve', prompt: data.prompt, choice: action === 'allow' ? 'once' : 'deny' }
  const match = /^choice\.(\d+)$/.exec(action)
  if (!match || ask.kind !== 'question') return null
  const index = Number(match[1])
  // The choice the button said, so a question that changed since doesn't take it.
  const shown = Array.isArray(ask.choices) && typeof ask.choices[index] === 'string' ? ask.choices[index] : null
  return { kind: 'pick', prompt: data.prompt, index, shown }
}

/**
 * Who a pushed message is from, of the `bots` this browser has pictures of: a chat's own Bot, or in a
 * room the one whose name the body starts with, when only one has it.
 */
function speakerOf(payload, bots) {
  if (payload.kind !== 'message' || !payload.chat || !bots) return null
  if (!payload.chat.startsWith('room:')) return bots[payload.chat] ? { ...bots[payload.chat], words: payload.body || '' } : null
  const said = Object.values(bots).filter((bot) => (payload.body || '').startsWith(bot.name + ': '))
  return said.length === 1 ? { ...said[0], room: payload.title, words: payload.body.slice(said[0].name.length + 2) } : null
}

/**
 * What `showNotification` gets for a push: a message is titled with the Bot that spoke, beside its
 * picture, and a room's starts with the room. With two gateways the body starts with which one, as
 * the Mac's subtitle does.
 */
function notificationFor(payload, gateway, names, max = maxActions(), bots = null) {
  const speaker = speakerOf(payload, bots)
  const title = (speaker && speaker.room ? speaker.name : payload.title) || 'Usual Bot'
  const named = gateway && names && Object.keys(names).length > 1 ? names[gateway] : null
  const body = [named, speaker && speaker.room, speaker ? speaker.words : payload.body].filter(Boolean).join(' · ')
  const options = {
    body,
    icon: (speaker && speaker.picture) || '/icon-192.png',
    badge: '/icon-192.png',
    silent: payload.sound === false,
    data: { gateway: gateway || null, chat: payload.chat || null, kind: payload.kind || null, prompt: payload.prompt || null, ask: (payload.prompt && payload.ask) || null }
  }
  // Only a request a Bot Chat shows carries `ask`: one asked in another app's chat is answered there.
  const actions = actionsFor(options.data.ask, max)
  if (actions.length) options.actions = actions
  // A chat's new notification replaces its last, and still alerts.
  if (payload.tag) {
    options.tag = payload.tag
    options.renotify = true
  }
  if (typeof payload.sent_at === 'number') options.timestamp = Math.round(payload.sent_at * 1000)
  return { title, options }
}

async function readState() {
  try {
    const response = await (await caches.open(STATE_CACHE)).match(STATE_URL)
    return response ? await response.json() : { badge: 0, names: {} }
  } catch {
    return { badge: 0, names: {} }
  }
}

async function readPictures(gateway) {
  if (!gateway) return null
  try {
    const response = await (await caches.open(STATE_CACHE)).match(PICTURES_URL + encodeURIComponent(gateway))
    return response ? await response.json() : null
  } catch {
    return null
  }
}

/** The app icon counts each pushed reply while no page shows it, as the Mac's notification extension does. */
async function bumpBadge(state) {
  const badge = (state.badge || 0) + 1
  if (self.navigator && self.navigator.setAppBadge) await self.navigator.setAppBadge(badge).catch(() => undefined)
  const cache = await caches.open(STATE_CACHE)
  await cache.put(STATE_URL, new Response(JSON.stringify({ ...state, badge }), { headers: { 'content-type': 'application/json' } }))
}

async function pages() {
  return self.clients.matchAll({ type: 'window', includeUncontrolled: true })
}

async function onPush(event) {
  let payload
  try {
    payload = event.data ? event.data.json() : {}
  } catch {
    payload = { body: event.data ? event.data.text() : '' }
  }
  const gateway = payload.gateway || scopeParts(self.registration.scope).gateway || null
  const windows = await pages()
  // A page of ours in front, on that chat: you're reading it (the plugin may not have heard yet).
  const reading = payload.chat
    ? windows.find((client) => {
        const shown = client.focused && chatOf(client.url)
        return shown && shown.chat === payload.chat && (!gateway || shown.gateway === gateway)
      })
    : null
  const state = await readState()
  const { title, options } = notificationFor(payload, gateway, state.names, maxActions(), await readPictures(gateway))
  if (reading) {
    reading.postMessage({ type: 'usualbot:push', gateway, chat: payload.chat })
    // Safari ends a subscription after three pushes that show nothing: this one shows, silent, and goes at once.
    const tag = options.tag || 'usualbot-reading'
    await self.registration.showNotification(title, { ...options, tag, renotify: false, silent: true })
    for (const shown of await self.registration.getNotifications({ tag })) shown.close()
    return
  }
  await self.registration.showNotification(title, options)
  if (payload.kind === 'message' && !payload.interim && !windows.some((client) => client.visibilityState === 'visible')) await bumpBadge(state)
  // Open pages look again at which gateways have news (the switcher's dot).
  for (const client of windows) client.postMessage({ type: 'usualbot:pushed', gateway })
}

/** Opens the chat a notification is about, or the Inbox for a routine's result: in a tab already open (the page navigates), or a new one. */
async function openChat(data) {
  const gateway = (data && data.gateway) || null
  const chat = (data && data.chat) || null
  const inbox = Boolean(gateway && data && data.inbox)
  const windows = await pages()
  const tab = windows.find((client) => client.focused) || windows.find((client) => client.visibilityState === 'visible') || windows[0]
  if (tab) {
    // Not `navigate`: a push registration doesn't control the page, and the page keeps its state.
    await Promise.resolve(tab.focus()).catch(() => undefined)
    tab.postMessage({ type: 'usualbot:open', gateway, chat, ...(inbox ? { inbox } : {}) })
    return
  }
  // `routinesPath` in src/features/shell/routes.ts.
  await self.clients.openWindow(inbox ? chatPath(gateway, null) + '/routines?show=inbox' : chatPath(gateway, chat))
}

/**
 * Hands what you picked on a notification to a tab, which answers in the chat: one on that
 * gateway if there is one, as it needn't switch. With none open, one opens on the chat and finds
 * the answer kept for it. The tab says how it went only when it didn't.
 */
async function handAnswer(data, response) {
  const gateway = data.gateway || null
  const windows = await pages()
  const tab =
    windows.find((client) => gateway && gatewayOf(client.url) === gateway) ||
    windows.find((client) => client.focused) ||
    windows.find((client) => client.visibilityState === 'visible') ||
    windows[0]
  if (tab) {
    tab.postMessage({ type: 'usualbot:answer', gateway, chat: data.chat, response })
    return
  }
  const cache = await caches.open(STATE_CACHE)
  const kept = { gateway, chat: data.chat, response, at: Date.now() }
  await cache.put(ANSWER_URL, new Response(JSON.stringify(kept), { headers: { 'content-type': 'application/json' } }))
  await self.clients.openWindow(chatPath(gateway, data.chat))
}

function onNotificationClick(event) {
  event.notification.close()
  const data = event.notification.data
  const response = responseFor(event.action, data)
  return response ? handAnswer(data, response) : openChat(data)
}

function keyBytes(key) {
  const base64 = key.replace(/-/g, '+').replace(/_/g, '/').padEnd(Math.ceil(key.length / 4) * 4, '=')
  return Uint8Array.from(atob(base64), (character) => character.charCodeAt(0))
}

/** The browser renewed this gateway's subscription: tell the gateway, as the page does on every load. */
async function resubscribe(event) {
  const { gateway, device } = scopeParts(self.registration.scope)
  if (!gateway || !device) return
  const base = '/api/gateways/' + encodeURIComponent(gateway) + '/http/api/plugins/usual-bot'
  let subscription = event.newSubscription
  if (!subscription) {
    let key = event.oldSubscription && event.oldSubscription.options && event.oldSubscription.options.applicationServerKey
    if (!key) {
      const answer = await fetch(base + '/web-push')
      if (!answer.ok) return
      key = keyBytes((await answer.json()).key)
    }
    subscription = await self.registration.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: key })
  }
  const json = subscription.toJSON()
  await fetch(base + '/devices/' + encodeURIComponent(device), {
    method: 'PUT',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ subscription: { endpoint: json.endpoint, keys: json.keys } })
  })
}

// MARK: - The installable app: start without a network

async function trim(cache) {
  const keys = await cache.keys()
  for (const old of keys.slice(0, Math.max(0, keys.length - APP_CACHE_LIMIT))) await cache.delete(old)
}

/** The page, and files whose name doesn't change: the network's when it answers, else the last one kept. */
async function networkFirst(request, key) {
  const cache = await caches.open(APP_CACHE)
  try {
    const response = await fetch(request)
    if (response.ok && response.type === 'basic') await cache.put(key, response.clone())
    return response
  } catch (error) {
    const kept = await cache.match(key)
    if (kept) return kept
    throw error
  }
}

/** Hashed build files never change: kept ones are used as they are. */
async function cacheFirst(request) {
  const cache = await caches.open(APP_CACHE)
  const kept = await cache.match(request)
  if (kept) return kept
  const response = await fetch(request)
  if (response.ok && response.type === 'basic') {
    await cache.put(request, response.clone())
    await trim(cache)
  }
  return response
}

/**
 * Keeps what was shared, the files as they came, and opens the page to pick a chat for it. Nothing
 * is sent from here. Something that can't be read leaves nothing, and the page says so.
 */
async function takeShare(request) {
  try {
    const form = await request.formData()
    const cache = await caches.open(SHARE_CACHE)
    for (const key of await cache.keys()) await cache.delete(key)
    const field = (name) => {
      const value = form.get(name)
      return typeof value === 'string' ? value : ''
    }
    const files = form.getAll('files').filter((file) => file && typeof file === 'object' && typeof file.size === 'number')
    for (const [index, file] of files.entries()) {
      await cache.put(SHARE_URL + '/' + index, new Response(file, { headers: { 'content-type': file.type || 'application/octet-stream' } }))
    }
    const kept = { title: field('title'), text: field('text'), url: field('url'), files: files.map((file) => ({ name: file.name || '', type: file.type || '' })), at: Date.now() }
    await cache.put(SHARE_URL, new Response(JSON.stringify(kept), { headers: { 'content-type': 'application/json' } }))
  } catch {
    // The page finds nothing, and says so.
  }
  return Response.redirect(new URL('/?share=1', self.location.origin).href, 303)
}

function onFetch(event) {
  const request = event.request
  if (scopeParts(self.registration.scope).gateway) return
  const url = new URL(request.url)
  if (request.method === 'POST' && url.origin === self.location.origin && url.pathname === '/share') return event.respondWith(takeShare(request))
  if (request.method !== 'GET') return
  // The API and its sockets always go to the server; the offline copy of chats is the page's own (IndexedDB).
  if (url.origin !== self.location.origin || url.pathname.startsWith('/api/')) return
  // Every address is the same page (the app routes itself), kept as `/`.
  if (request.mode === 'navigate') event.respondWith(networkFirst(request, '/'))
  else if (url.pathname.startsWith('/assets/')) event.respondWith(cacheFirst(request))
  else if (APP_FILES.includes(url.pathname)) event.respondWith(networkFirst(request, url.pathname))
}

if (typeof self.addEventListener === 'function') {
  self.addEventListener('install', () => self.skipWaiting())
  self.addEventListener('activate', (event) => event.waitUntil(self.clients.claim()))
  self.addEventListener('push', (event) => event.waitUntil(onPush(event)))
  self.addEventListener('notificationclick', (event) => event.waitUntil(onNotificationClick(event)))
  self.addEventListener('pushsubscriptionchange', (event) => event.waitUntil(resubscribe(event)))
  self.addEventListener('fetch', onFetch)
}

// For tests (tests/notifications/sw.test.ts), which run this file with a stand-in `self`.
self.usualBotWorker = { scopeParts, chatPath, chatOf, gatewayOf, notificationFor, actionsFor, choiceTitle, responseFor, onPush, openChat, handAnswer, onNotificationClick, resubscribe, takeShare, onFetch }
