/** The HTML of `/versions`. It has no script: Stop's question is a popover, which the browser opens by itself. */
import { chart } from './chart.js'
import { icon } from './icon.js'
import { everyVersion } from './installs.js'
import { style } from './style.js'
import { text } from './words.js'

const noun = (count) => (count === 1 ? 'iPhone' : 'iPhones')

/** `rows` are the totals for `days`, and `when` writes a time where the person looking is. */
export function versionsHTML({ installs, stops, days, rows, when, problem }) {
  const versions = everyone(installs, when)
  const today = rows.filter(({ day }) => day === days.at(-1))
  const parts = { installs, stops, days, rows, when, noun, versions, today, all: today.reduce((sum, { apps }) => sum + apps, 0) }
  const span = (length) => `<a href="/versions?days=${length}"${length === days.length ? ' aria-current="true"' : ''}>${length} days</a>`
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="robots" content="noindex"><title>iPhone versions · Usual Bot</title><link rel="icon" href="${icon}"><style>${style}</style></head><body>
<header><img src="${icon}" alt="" width="28" height="28"><h1>iPhone versions</h1></header>
<main>${problem ? `<p class="problem" role="alert">${text(problem)}</p>` : ''}
${newestCard(parts)}
<section class="panel"><div class="title"><h2>Who’s on what</h2><nav class="choice small" aria-label="Period">${span(14)}${span(30)}</nav></div>
${rows.some(({ apps }) => apps > 0) ? chart({ ...parts, stopped: stops }) : `<div class="empty"><p>Nothing counted yet</p><small>An iPhone counts the next time it looks for updates.</small></div>`}
</section>
${history(parts)}
${olderInstalls(parts)}
<footer>Each iPhone counts once a day, when it looks for updates. Days are in UTC.</footer></main></body></html>`
}

function everyone(installs, when) {
  return [...everyVersion(installs).map((version) => ({ ...version, label: when(version.at) })), { id: 'installed', label: 'As installed', words: 'No update since the app was installed', at: null }]
}

const counted = (rows, id) => rows.filter(({ version }) => version === id).reduce((sum, { apps, failed }) => ({ apps: sum.apps + apps, failed: sum.failed + failed }), { apps: 0, failed: 0 })
const figure = (name, value, note, tone = '') => `<div><dt>${name}</dt><dd class="${tone}">${value}<small>${note}</small></dd></div>`

function newestCard({ installs, stops, rows, today, all, when }) {
  const [install] = installs
  if (!install) return '<section class="panel empty"><p>Nothing is published yet</p><small>Run <code>pnpm publish-update</code> in Mobile/.</small></section>'
  const { newest, back, runtime } = install
  const at = stops.get(newest.id)
  const isStopped = at !== undefined
  const { apps } = counted(today, newest.id)
  const { failed } = counted(rows, newest.id)
  return `<section class="panel newest${isStopped ? ' is-stopped' : ''}">
<div class="top"><div><p class="state">${isStopped ? `Stopped ${when(at)}` : 'Live'}</p><h2>${text(newest.words) || 'No description'}</h2>
<p class="meta">Published ${when(newest.at)}<span>${text(newest.id.slice(0, 8))}</span>${newest.commit ? `<span>commit ${text(newest.commit)}</span>` : ''}<span>install ${text(runtime.slice(0, 8))}</span></p></div>
${isStopped ? '' : stopButton(newest)}</div>
${isStopped ? `<p class="told">Nobody else gets it. ${goesBack(back, when)} To offer it again, publish it again from the Mac.</p>` : ''}
<dl>${figure('Counted today', all, noun(all))}${figure('On this version', all === 0 ? '–' : `${Math.round((apps / all) * 100)}%`, all === 0 ? 'of today’s' : `${apps} ${noun(apps)}`)}${figure('Didn’t start', failed, `${noun(failed)} so far`, failed > 0 ? 'bad' : '')}${figure('Goes back to', back ? when(back.at) : 'Nothing', !back ? 'the first for this install' : isStopped ? 'when it’s next open' : 'if you stop it', 'words')}</dl>
</section>${isStopped ? '' : stopQuestion(newest, back, when)}`
}

const goesBack = (back, when) => (back ? `iPhones that have it go back to the one from ${when(back.at)}, the next time the app is open and nobody is using it.` : 'iPhones that have it keep it until you publish a fix: there’s no version before it for this install.')
const stopButton = ({ id }) => `<button type="button" class="stop" popovertarget="stop-${text(id)}">Stop…</button>`
const stopQuestion = ({ id, words }, back, when) => `<div popover id="stop-${text(id)}" role="dialog" aria-labelledby="ask-${text(id)}" class="question"><h2 id="ask-${text(id)}">Stop This Version?</h2>
<p><b>${text(words) || 'No description'}</b></p><p>Nobody else gets it. ${goesBack(back, when)}</p><p>To offer it again, you publish it again from the Mac.</p>
<form method="post" action="/versions/stop"><input type="hidden" name="id" value="${text(id)}"><button type="button" popovertarget="stop-${text(id)}" popovertargetaction="hide">Cancel</button><button class="sure">Stop Version</button></form></div>`

/** Every version, newest first: what became of it, who has it today and whether it started. */
function history({ installs, versions, stops, rows, today, all }) {
  const newest = installs[0]?.newest.id
  const inUse = (id) => rows.some(({ version, apps }) => version === id && apps > 0)
  // Older installs' own are below; those still in use belong here too.
  const own = new Set(installs.slice(0, 1).flatMap((install) => [install.newest, ...install.past]).map(({ id }) => id))
  const listed = versions.filter(({ id }) => own.has(id) || inUse(id))
  if (listed.length === 0) return ''
  const row = ({ id, label, words }) => {
    const { apps } = counted(today, id)
    const { failed } = counted(rows, id)
    const share = all === 0 ? 0 : Math.round((apps / all) * 100)
    const state = stops.has(id) ? ['stopped', 'Stopped'] : id === newest ? ['live', 'Live'] : ['', id === 'installed' ? '' : 'Replaced']
    return `<li><div class="name"><b>${text(words || label)}</b><small>${words ? text(label) : ''}</small></div>
${all === 0 ? '<div></div>' : `<div class="share" role="img" aria-label="${share}% today, ${apps} ${noun(apps)}"><span><i style="width:${share}%"></i></span><em>${share}%</em></div>`}
<p class="fails${failed > 0 ? ' bad' : ''}">${failed > 0 ? `${failed} didn’t start` : ''}</p><p class="tag ${state[0]}">${state[1]}</p></li>`
  }
  return `<section class="history"><h2>History</h2><ol class="panel">${listed.map(row).join('')}</ol></section>`
}

/** Phones that haven't installed the app since: each gets the last version made for its install. */
function olderInstalls({ installs, stops, when }) {
  const older = installs.slice(1)
  if (older.length === 0) return ''
  const row = ({ runtime, newest, back }) => {
    const at = stops.get(newest.id)
    return `<li><div class="name"><b>${text(newest.words) || when(newest.at)}</b><small>${newest.words ? `${when(newest.at)}, ` : ''}install ${text(runtime.slice(0, 8))}</small></div>${at === undefined ? `${stopButton(newest)}${stopQuestion(newest, back, when)}` : `<p class="tag stopped">Stopped</p>`}</li>`
  }
  return `<details class="history"><summary>Older installs<span>${older.length}</span></summary><p>iPhones that haven’t installed the app since. Each gets the last version made for its install.</p><ol class="panel">${older.map(row).join('')}</ol></details>`
}
