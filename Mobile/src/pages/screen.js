// Draws a Bot's computer with noVNC, in a web view of the phone's app: it dials the gateway itself, so
// no picture crosses into React Native. The app says what to open and who's in control
// (`src/screen/screenPage.ts`), and hears how it goes.
import RFB from '@novnc/novnc'

const post = (type, body = {}) => window.ReactNativeWebView.postMessage(JSON.stringify({ type, ...body }))
let client = null
let socket = null
/** Since the last report: pictures drawn, bytes, the longest gap, and how long touches took to show. */
let seen = null
const fresh = () => ({ frames: 0, bytes: 0, last: 0, gap: 0, touched: 0, touches: 0, answer: 0 })

function watchPictures() {
  seen = fresh()
  const display = client._display
  const flip = display.flip.bind(display)
  display.flip = (...given) => {
    const now = performance.now()
    if (seen.last) seen.gap = Math.max(seen.gap, now - seen.last)
    seen.last = now
    seen.frames++
    if (seen.touched) {
      seen.answer = Math.max(seen.answer, now - seen.touched)
      seen.touches++
      seen.touched = 0
    }
    return flip(...given)
  }
}
addEventListener('touchend', () => {
  if (seen && client && !client.viewOnly) seen.touched ||= performance.now()
}, { capture: true, passive: true })
setInterval(() => {
  if (!seen || seen.frames === 0) return
  post('pictures', { frames: seen.frames, kb: Math.round(seen.bytes / 1024), gap_ms: Math.round(seen.gap), touches: seen.touches, answer_ms: Math.round(seen.answer) })
  seen = { ...fresh(), touched: seen.touched }
}, 5000)

window.usual = {
  open(address, canControl) {
    socket = new WebSocket(address)
    socket.binaryType = 'arraybuffer'
    const started = performance.now()
    socket.addEventListener('open', () => post('opened', { ms: Math.round(performance.now() - started) }))
    socket.addEventListener('message', ({ data }) => seen && (seen.bytes += data.byteLength ?? 0))
    // noVNC takes `onclose` for itself; the gateway's verdict is in the code.
    socket.addEventListener('close', ({ code, reason }) => post('closed', { code, reason }))
    client = new RFB(document.getElementById('screen'), socket, { shared: true })
    client.scaleViewport = true
    client.resizeSession = false
    client.focusOnClick = false
    client.background = '#101010'
    client.addEventListener('connect', () => post('connected', { ms: Math.round(performance.now() - started) }))
    client.addEventListener('securityfailure', ({ detail }) => post('refused', { reason: String(detail?.reason ?? '') }))
    watchPictures()
    this.control(canControl)
  },
  control(canControl) {
    document.body.classList.toggle('watching', !canControl)
    if (client) client.viewOnly = !canControl
  },
  key(keysym) {
    client?.sendKey(keysym, null, true)
    client?.sendKey(keysym, null, false)
  },
  close(code, reason) {
    socket?.close(code, reason)
  }
}
addEventListener('error', ({ message }) => post('broke', { words: String(message) }))
post('ready')
