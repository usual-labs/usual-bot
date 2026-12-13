/**
 * The traffic lights' corner (src/titleBar.ts): no control the page draws may sit under it, in any
 * view that reaches the window's top left. Each view is opened in the hidden smoke window, wide and
 * at the phone's width, and every visible control whose box enters the lights' room fails it.
 */
import { sleep, until } from './launch.mjs'

/** The controls that are on top somewhere inside the lights' room, by their names. */
const underLights = `(() => {
  const css = getComputedStyle(document.documentElement)
  const left = parseFloat(css.getPropertyValue('--desktop-lights-left')) || 90
  const top = parseFloat(css.getPropertyValue('--desktop-lights-top')) || 38
  const found = []
  for (const element of document.querySelectorAll('button, a[href], input, textarea, select, [role="button"], [role="tab"], [role="link"], [role="textbox"], [role="switch"]')) {
    const box = element.getBoundingClientRect()
    if (!box.width || !box.height || box.left >= left || box.top >= top || box.right <= 0 || box.bottom <= 0) continue
    // Only what a click there would reach: not what an overlay covers.
    const x = (Math.max(box.left, 0) + Math.min(box.right, left)) / 2
    const y = (Math.max(box.top, 0) + Math.min(box.bottom, top)) / 2
    const hit = document.elementFromPoint(x, y)
    if (hit && (hit === element || element.contains(hit))) found.push((element.getAttribute('aria-label') || element.textContent || element.tagName).trim().slice(0, 40) + ' at ' + Math.round(box.left) + ',' + Math.round(box.top))
  }
  return JSON.stringify({ left, top, found })
})()`

const wide = { width: 1200, height: 800 }
const narrowWide = { width: 760, height: 560 }
const phone = { width: 480, height: 820 }

// Forge's screenshots are yesterday's, further up its chat: scroll up until one is there, then click it.
const clickLabelled = (label) => `(() => {
  const target = [...document.querySelectorAll('main button, main [role="button"]')].find((element) => (element.getAttribute('aria-label') || element.textContent || '').includes(${JSON.stringify(label)}))
  if (target) {
    target.click()
    return true
  }
  for (const element of document.querySelectorAll('main *')) if (element.scrollHeight > element.clientHeight + 4 && getComputedStyle(element).overflowY !== 'visible') element.scrollTop = 0
  return false
})()`

/** Each view: where it lives, its size, what shows once it's drawn, and what to click to open it from there. */
const views = [
  { name: 'the sidebar and a chat', path: '/g/demo-work/c/ops', size: wide, ready: 'main[aria-label="Ops"]' },
  { name: 'a Bot’s Computer', path: '/g/demo-work/c/ops/computer', size: wide, ready: '[aria-label="Close Computer"]' },
  { name: 'a Bot’s Browser', path: '/g/demo-work/c/ops/browser', size: wide, ready: '[aria-label="Close Browser"]' },
  { name: 'a picture full size', path: '/g/demo-work/c/forge', size: wide, click: 'Image search-desktop', ready: '[role="dialog"] [aria-label="Close"]' },
  { name: 'a file', path: '/g/demo-work/c/forge', size: wide, click: 'search-spec', ready: '[data-slot="file-viewer"]' },
  { name: 'Settings', path: '/settings', size: narrowWide, ready: '[aria-label="Close Settings"]' },
  { name: 'the collapsed sidebar', path: '/g/demo-work/c/ops', size: narrowWide, rail: true, ready: 'main[aria-label="Ops"]' },
  { name: 'the Welcome', path: '/?demo-welcome', size: wide, ready: 'main h1' },
  { name: 'the phone’s list', path: '/', size: phone, ready: 'nav[aria-label="Chat list"] button' },
  { name: 'the phone’s chat', path: '/g/demo-work/c/ops', size: phone, ready: '[aria-label="Chats"]' },
  { name: 'the phone’s Computer', path: '/g/demo-work/c/ops/computer', size: phone, ready: '[aria-label="Close Computer"]' },
  { name: 'the phone’s Browser', path: '/g/demo-work/c/ops/browser', size: phone, ready: '[aria-label="Close Browser"]' },
  { name: 'the phone’s picture full size', path: '/g/demo-work/c/forge', size: phone, click: 'Image search-desktop', ready: '[role="dialog"] [aria-label="Close"]' },
  { name: 'the phone’s file viewer', path: '/g/demo-work/c/forge', size: phone, click: 'search-spec', ready: '[data-slot="file-viewer"]' },
  { name: 'the phone’s Settings', path: '/settings', size: phone, ready: '[aria-label="Close Settings"]' },
  { name: 'a page of the phone’s Settings', path: '/settings/general', size: phone, ready: '[aria-label="Close Settings"]' },
  { name: 'the phone’s Welcome', path: '/?demo-welcome', size: phone, ready: 'main h1' }
]

export async function checkCorners(page, check) {
  try {
    for (const view of views) {
      await page.send('Emulation.setDeviceMetricsOverride', { width: view.size.width, height: view.size.height, deviceScaleFactor: 0, mobile: false })
      await page.evaluate(`(() => {
        if (${Boolean(view.rail)}) localStorage.setItem('usualbot.sidebarWidth', '88')
        else localStorage.removeItem('usualbot.sidebarWidth')
        location.href = ${JSON.stringify(view.path)}
        return true
      })()`)
      await sleep(300)
      if (view.click) {
        await until(page, `document.readyState === 'complete' && ${clickLabelled(view.click)}`)
      }
      await until(page, `document.readyState === 'complete' && !!document.querySelector(${JSON.stringify(view.ready)})`)
      // Past the overlays' entrance.
      await sleep(400)
      const seen = JSON.parse(await page.evaluate(underLights))
      const size = `${view.size.width}×${view.size.height}`
      check(`nothing under the traffic lights: ${view.name} (${size})`, seen.found.length === 0, seen.found.length ? seen.found.join('; ') : `clear of ${seen.left}×${seen.top}`)
    }
  } finally {
    await page.send('Emulation.clearDeviceMetricsOverride', {})
    await page.evaluate(`(() => { localStorage.removeItem('usualbot.sidebarWidth'); return true })()`)
  }
}
