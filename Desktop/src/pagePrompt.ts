import { BrowserWindow } from 'electron'
import { pageAddress } from './pageAddress.js'

/** Asks for the address of a server to load the screens from; `null` when the window is closed instead. */
export function askForPage(parent: BrowserWindow | null, suggested: string): Promise<string | null> {
  return new Promise((resolve) => {
    let answer: string | null = null
    const window = new BrowserWindow({
      width: 420,
      height: 190,
      resizable: false,
      minimizable: false,
      maximizable: false,
      title: 'Load Screens From',
      ...(parent && !parent.isDestroyed() ? { parent, modal: false } : {}),
      webPreferences: { sandbox: true, contextIsolation: true, nodeIntegration: false }
    })
    window.setMenuBarVisibility(false)
    const show = (address: string, problem: string) => void window.loadURL(`data:text/html;charset=utf-8,${encodeURIComponent(form(address, problem))}`)
    // The form "goes" to an address that doesn't exist, which is how its answer gets here without a bridge.
    window.webContents.on('will-navigate', (event) => {
      event.preventDefault()
      if (!event.url.startsWith(answers)) return
      const typed = new URL(event.url).searchParams.get('address') ?? ''
      answer = pageAddress(typed)
      if (answer === null) show(typed, 'Use an address on this Mac, your local network or Tailscale.')
      else window.close()
    })
    window.on('closed', () => resolve(answer))
    show(suggested, '')
  })
}

const answers = 'https://page.usual-bot.invalid/'

function form(address: string, problem: string): string {
  const plain = (text: string) => text.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;')
  return `<!doctype html><meta charset="utf-8"><title>Load Screens From</title>
<style>:root{color-scheme:light dark}body{font:13px/1.4 system-ui;margin:20px}input{font:inherit;width:100%;box-sizing:border-box;padding:6px 8px;margin:10px 0 6px}p{margin:0;opacity:.75}button{font:inherit;float:right;margin-top:8px;padding:4px 14px}</style>
<form action="${answers}"><label for="address">The address of a server running Usual Bot’s screens</label>
<input id="address" name="address" value="${plain(address)}" placeholder="127.0.0.1:5173" autofocus spellcheck="false">
<p>${plain(problem || 'It gets everything the app has, your signed-in gateways included.')}</p><button>Load</button></form>`
}
