/**
 * `/versions`: what each iPhone install gets, and Stop. It can only choose between versions the
 * publisher's Mac has signed (`published.back`), so whoever gets in here can't put code on a phone.
 */
import { isLetIn } from './access.js'
import { allStops, stop } from './stops.js'

const safe = {
  'content-type': 'text/html; charset=utf-8',
  'cache-control': 'no-store',
  'content-security-policy': "default-src 'none'; style-src 'unsafe-inline'; form-action 'self'; frame-ancestors 'none'; base-uri 'none'",
  'referrer-policy': 'same-origin',
  'x-content-type-options': 'nosniff'
}

export async function versionsPage(request, env, letIn = isLetIn) {
  if (!(await letIn(request, env))) return new Response('Not found', { status: 404 })
  const url = new URL(request.url)
  const installs = await everyInstall(env, url)

  if (url.pathname === '/versions/stop') {
    if (request.method !== 'POST') return new Response('Use POST', { status: 405, headers: { allow: 'POST' } })
    // Signed in or not, another site can't press it.
    if (request.headers.get('origin') !== url.origin) return new Response('Not from here', { status: 403 })
    const id = (await request.formData()).get('id')
    if (!installs.some(({ newest }) => newest.id === id)) return new Response(page('<p>That version isn’t the newest any more, so there’s nothing to stop. <a href="/versions">Back to versions</a></p>'), { status: 409, headers: safe })
    await stop(env, id)
    return new Response(null, { status: 303, headers: { location: '/versions' } })
  }
  if (url.pathname !== '/versions' || request.method !== 'GET') return new Response('Not found', { status: 404 })
  return new Response(page(body(installs, await allStops(env), url.searchParams.get('stop'), day(request.cf?.timezone))), { headers: safe })
}

/** Each native build with what's published for it, the one published to last first. */
async function everyInstall(env, url) {
  const list = await env.ASSETS.fetch(new URL('/manifests/list.json', url))
  if (!list.ok) return []
  const installs = await Promise.all(
    (await list.json()).map(async ({ platform, runtime }) => {
      const published = await (await env.ASSETS.fetch(new URL(`/manifests/${platform}/${runtime}.json`, url))).json()
      return { runtime, newest: summary(published.manifest), back: published.back ? summary(published.back.manifest) : null, past: published.past ?? [] }
    })
  )
  return installs.sort((a, b) => b.newest.at.localeCompare(a.newest.at))
}

function summary(manifest) {
  const { id, createdAt, extra } = JSON.parse(manifest)
  return { id, at: extra?.returnsTo?.createdAt ?? createdAt, words: extra?.made?.words ?? '', commit: extra?.made?.commit ?? '' }
}

function day(timeZone) {
  const write = (zone) => new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', timeZone: zone })
  let format
  try {
    format = write(timeZone ?? 'UTC')
  } catch {
    format = write('UTC')
  }
  return (at) => format.format(new Date(at))
}

const text = (words) => String(words).replace(/[&<>"']/g, (letter) => `&#${letter.charCodeAt(0)};`)

function body(installs, stops, asked, when) {
  const [first, ...others] = installs
  if (!first) return '<p>Nothing is published yet.</p>'
  const past = first.past.map((version) => `<tr><td><b>${when(version.at)}</b><small>${text(version.words)}</small></td><td>${stops.has(version.id) ? `<span class="bad">Stopped</span> ${when(stops.get(version.id))}` : 'Replaced'}</td></tr>`)
  return `${card(first, stops, asked, when)}
${past.length > 0 ? `<h2>Before it</h2><table>${past.join('')}</table>` : ''}
${others.length > 0 ? `<details${others.some(({ newest }) => newest.id === asked) ? ' open' : ''}><summary>Older installs</summary><p>Phones that haven’t installed the app since. Each gets the last version made for its install.</p>${others.map((each) => card(each, stops, asked, when)).join('')}</details>` : ''}`
}

function card({ runtime, newest, back }, stops, asked, when) {
  const at = stops.get(newest.id)
  const goesBack = back ? `Phones that have it go back to the version from ${when(back.at)}, the next time the app is open and nobody is using it` : 'Phones that have it keep it until you publish a fix: there’s no version before it for this install'
  const state = at !== undefined
    ? `<p><b class="bad">Stopped ${when(at)}.</b> Nobody else gets it. ${goesBack}.</p><p>To offer it again, publish it again from the Mac.</p>`
    : asked === newest.id
      ? `<p>Stop this version? Nobody else gets it. ${goesBack}. To offer it again, you publish it again from the Mac.</p>
<form method="post" action="/versions/stop"><input type="hidden" name="id" value="${text(newest.id)}"><button class="bad">Stop This Version</button> <a class="button" href="/versions">Cancel</a></form>`
      : `<p>Every phone gets it the next time the app is opened.</p><p><a class="button bad" href="/versions?stop=${encodeURIComponent(newest.id)}">Stop…</a></p>`
  return `<section><h2>${when(newest.at)}</h2><p>${text(newest.words) || 'No description'}</p>${state}<small>Version ${text(newest.id.slice(0, 8))}${newest.commit ? `, commit ${text(newest.commit)}` : ''}, install ${text(runtime.slice(0, 8))}</small></section>`
}

const page = (content) => `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="robots" content="noindex"><title>Usual Bot versions</title><style>
:root{color-scheme:light dark;--bg:light-dark(#fff,#0a0b0d);--ink:light-dark(#0a0b0d,#f5f6f7);--body:light-dark(#404851,#bfc8d2);--meta:light-dark(#66727f,#8a96a5);--line:light-dark(#dfe4ea,#262b31);--bad:light-dark(#c4212b,#ff6b6b)}
*{box-sizing:border-box}body{margin:0;background:var(--bg);color:var(--body);font:400 16px/1.5 -apple-system,system-ui,sans-serif}
main{max-width:680px;margin:0 auto;padding:40px 16px 80px}h1,h2{color:var(--ink);margin:0;text-wrap:balance}h1{font-size:28px;letter-spacing:-.02em}h2{font-size:19px}
h1+p{margin:4px 0 28px}section{border:1px solid var(--line);border-radius:14px;padding:20px;margin:0 0 16px}section p{margin:6px 0 14px}section+h2{margin:36px 0 8px}
small{color:var(--meta);font-size:14px}b{color:var(--ink);font-weight:600}.bad,b.bad{color:var(--bad)}
.button,button{display:inline-flex;align-items:center;min-height:44px;padding:0 18px;border:1px solid var(--line);border-radius:10px;background:none;color:var(--ink);font:inherit;font-weight:600;text-decoration:none;cursor:pointer;margin:0 6px 6px 0}
.button.bad{color:var(--bad)}button.bad{background:light-dark(#c4212b,#b3202a);border-color:transparent;color:#fff}a{color:var(--ink)}:focus-visible{outline:2px solid var(--ink);outline-offset:2px}
table{width:100%;border-collapse:collapse}td{border-top:1px solid var(--line);padding:12px 12px 12px 0;vertical-align:top}td:last-child{text-align:right;padding-right:0;white-space:nowrap;color:var(--meta)}td small{display:block}
details{margin-top:36px}summary{color:var(--ink);font-weight:600;font-size:19px;cursor:pointer;min-height:44px}
</style></head><body><main><h1>Versions</h1><p>The iPhone app’s screens. Stop one, and phones get the version before it.</p>${content}</main></body></html>`
