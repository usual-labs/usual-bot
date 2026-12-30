/** The HTML of `/versions`. It has no script: Stop's question is a popover, which the browser opens by itself. */
import { apps } from './apps.js'
import { chart } from './chart.js'
import { icon } from './icon.js'
import { everyVersion } from './installs.js'
import { style } from './style.js'
import { text } from './words.js'

/** `rows` are the totals for `days`, and `when` writes a time where the person looking is. */
export function versionsHTML({ name, installs, stops, days, rows, when, problem }) {
  const app = apps[name]
  const versions = [...everyVersion(installs).map((version) => ({ ...version, label: app.label(version, when) })), ...(app.withoutUpdate ? [app.withoutUpdate] : [])]
  const today = rows.filter(({ day }) => day === days.at(-1))
  const parts = { name, app, installs, stops, days, rows, when, noun: app.noun, versions, today, all: today.reduce((sum, { apps: count }) => sum + count, 0) }
  const span = (length) => `<a href="/versions?app=${name}&amp;days=${length}"${length === days.length ? ' aria-current="true"' : ''}>${length} days</a>`
  const tab = (each) => `<a href="/versions?app=${each}"${each === name ? ' aria-current="page"' : ''}>${apps[each].title}</a>`
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="robots" content="noindex"><title>${app.title} versions · Usual Bot</title><link rel="icon" href="${icon}"><style>${style}</style></head><body>
<header><img src="${icon}" alt="" width="28" height="28"><h1>Versions</h1><nav class="choice" aria-label="App">${tab('iphone')}${tab('mac')}</nav></header>
<main>${problem ? `<p class="problem" role="alert">${text(problem)}</p>` : ''}
${newestCards(parts)}
<section class="panel"><div class="title"><h2>Who’s on what</h2><nav class="choice small" aria-label="Period">${span(14)}${span(30)}</nav></div>
${rows.some(({ apps: count }) => count > 0) ? chart({ ...parts, stopped: stops }) : `<div class="empty"><p>Nothing counted yet</p><small>${text(app.title === 'Mac' ? 'A Mac' : 'An iPhone')} counts the next time it looks for updates.</small></div>`}
</section>
${history(parts)}
${olderInstalls(parts)}
<footer>${app.foot}</footer></main></body></html>`
}

const counted = (rows, id) => rows.filter(({ version }) => version === id).reduce((sum, { apps: count, failed }) => ({ count: sum.count + count, failed: sum.failed + failed }), { count: 0, failed: 0 })
const figure = (title, value, note, tone = '') => `<div><dt>${title}</dt><dd class="${tone}">${value}<small>${note}</small></dd></div>`

/** Each as one install with only a beta or only what everyone gets. */
const betasIn = (installs) => installs.flatMap(({ runtime, beta }) => (beta ? [{ runtime, ...beta }] : []))
const publicIn = (installs) => installs.filter(({ newest }) => newest !== null)

function newestCards(parts) {
  const { app, installs } = parts
  const [beta] = betasIn(installs)
  const [everyone] = publicIn(installs)
  if (!beta && !everyone) return `<section class="panel newest empty"><p>Nothing is published yet</p><small>${app.publish}</small></section>`
  return [beta, everyone].map((install) => (install ? newestCard(parts, install) : '')).join('\n')
}

function newestCard(parts, { newest, back, runtime }) {
  const { name, app, stops, rows, today, all, when, noun } = parts
  const at = stops.get(newest.id)
  const isStopped = at !== undefined
  const { count } = counted(today, newest.id)
  const { failed } = counted(rows, newest.id)
  const label = app.label(newest, when)
  const facts = [`${label === when(newest.at) ? '' : `<b>${text(label)}</b> `}Published ${when(newest.at)}`, ...(runtime ? [text(newest.id.slice(0, 8))] : []), ...(newest.commit ? [`commit ${text(newest.commit)}`] : []), ...(runtime ? [`install ${text(runtime.slice(0, 8))}`] : [])]
  const button = !isStopped ? stopButton(newest) : app.canOfferAgain ? `<form method="post" action="/versions/offer">${chosen(name, newest)}<button>Offer Again</button></form>` : ''
  const figures = [
    figure('Counted today', all, noun(all)),
    figure('On this version', all === 0 ? '–' : `${Math.round((count / all) * 100)}%`, all === 0 ? 'of today’s' : `${count} ${noun(count)}`),
    ...(app.saysWhatFailed ? [figure('Didn’t start', failed, `${noun(failed)} so far`, failed > 0 ? 'bad' : '')] : []),
    figure('Goes back to', back ? text(app.label(back, when)) : 'Nothing', !back ? (runtime ? 'the first for this install' : 'the first one') : isStopped ? app.goesBackWhen : 'if you stop it', 'words')
  ]
  return `<section class="panel newest${isStopped ? ' is-stopped' : ''}">
<div class="top"><div><p class="state">${isStopped ? `Stopped ${when(at)}` : newest.beta ? 'Beta' : 'Live'}</p><h2>${text(newest.words) || 'No description'}</h2>
<p class="meta">${facts.map((fact, index) => (index === 0 ? fact : `<span>${fact}</span>`)).join('')}</p></div>
${button}</div>
${isStopped ? `<p class="told">Nobody else gets it. ${goesBack(parts, back)} ${app.offerAgain}</p>` : ''}
<dl style="--figures:${figures.length}">${figures.join('')}</dl>
</section>${isStopped ? '' : stopQuestion(parts, newest, back)}`
}

const goesBack = ({ app, when }, back) => (back ? app.goesBack(text(app.label(back, when))) : app.staysPut)
const chosen = (name, { id }) => `<input type="hidden" name="app" value="${name}"><input type="hidden" name="id" value="${text(id)}">`
const stopButton = ({ id }) => `<button type="button" class="stop" popovertarget="stop-${text(id)}">Stop…</button>`
const stopQuestion = (parts, version, back) => `<div popover id="stop-${text(version.id)}" role="dialog" aria-labelledby="ask-${text(version.id)}" class="question"><h2 id="ask-${text(version.id)}">Stop This Version?</h2>
<p><b>${text(version.words) || 'No description'}</b></p><p>Nobody else gets it. ${goesBack(parts, back)}</p><p>${parts.app.offerAgain}</p>
<form method="post" action="/versions/stop">${chosen(parts.name, version)}<button type="button" popovertarget="stop-${text(version.id)}" popovertargetaction="hide">Cancel</button><button class="sure">Stop Version</button></form></div>`

/** Every version, newest first: what became of it, who has it today and whether it started. */
function history({ installs, versions, stops, rows, today, all, noun }) {
  const [install] = publicIn(installs)
  const [beta] = betasIn(installs)
  // What anybody new gets. A way back has its own ID, and the time of the version it is.
  const live = !install ? null : stops.has(install.newest.id) ? install.back?.at : install.newest.at
  const inUse = (id) => rows.some(({ version, apps: count }) => version === id && count > 0)
  // Older installs' own are below; those still in use belong here too.
  const own = new Set([...(beta ? [beta.newest] : []), ...(install ? [install.newest, ...install.past] : [])].map(({ id }) => id))
  const listed = versions.filter(({ id }) => own.has(id) || inUse(id))
  if (listed.length === 0) return ''
  const row = ({ id, label, words, at, beta: isBeta }) => {
    const { count } = counted(today, id)
    const { failed } = counted(rows, id)
    const share = all === 0 ? 0 : Math.round((count / all) * 100)
    const state = stops.has(id) ? ['stopped', 'Stopped'] : at !== null && at === live ? ['live', 'Live'] : isBeta ? ['', 'Beta'] : ['', id === 'installed' ? '' : 'Replaced']
    return `<li><div class="name"><b>${text(words || label)}</b><small>${words ? text(label) : ''}</small></div>
${all === 0 ? '<div></div>' : `<div class="share" role="img" aria-label="${share}% today, ${count} ${noun(count)}"><span><i style="width:${share}%"></i></span><em>${share}%</em></div>`}
<p class="fails${failed > 0 ? ' bad' : ''}">${failed > 0 ? `${failed} didn’t start` : ''}</p><p class="tag ${state[0]}">${state[1]}</p></li>`
  }
  return `<section class="history"><h2>History</h2><ol class="panel">${listed.map(row).join('')}</ol></section>`
}

/** Phones that haven't installed the app since: each gets the last version made for its install. */
function olderInstalls(parts) {
  const { installs, stops, when } = parts
  const older = [...publicIn(installs).slice(1), ...betasIn(installs).slice(1)]
  if (older.length === 0) return ''
  const row = ({ runtime, newest, back }) => {
    const at = stops.get(newest.id)
    return `<li><div class="name"><b>${text(newest.words) || when(newest.at)}</b><small>${newest.words ? `${when(newest.at)}, ` : ''}${newest.beta ? 'beta, ' : ''}install ${text(runtime.slice(0, 8))}</small></div>${at === undefined ? `${stopButton(newest)}${stopQuestion(parts, newest, back)}` : `<p class="tag stopped">Stopped</p>`}</li>`
  }
  return `<details class="history"><summary>Older installs<span>${older.length}</span></summary><p>iPhones that haven’t installed the app since. Each gets the last version made for its install.</p><ol class="panel">${older.map(row).join('')}</ol></details>`
}
