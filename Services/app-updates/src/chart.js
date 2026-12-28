/**
 * Who's on which version, day by day: a column for each day, a share for each version. No script
 * draws it, so what a column says when you point at it is there from the start, hidden.
 */
import { text } from './words.js'

/** Newer is stronger. More versions than this share one grey. */
const shades = 4

/**
 * `rows` are the day's totals, `versions` newest first with a `label`, and what was stopped is red.
 * Versions nobody published here ("other", or one from long ago) are the last, grey.
 */
export function chart({ days, rows, versions, stopped, noun }) {
  const inUse = versions.filter(({ id }) => rows.some(({ version, apps }) => version === id && apps > 0))
  const shown = inUse.slice(0, shades)
  const isShown = new Set(shown.map(({ id }) => id))
  const hasRest = rows.some(({ version, apps }) => apps > 0 && !isShown.has(version))
  let shade = 0
  const series = [
    ...shown.map(({ id, label }) => ({ id, label, tone: stopped.has(id) ? 'stopped' : `v${++shade}`, note: stopped.has(id) ? ', stopped' : '' })),
    ...(hasRest ? [{ id: null, label: 'Older', tone: 'rest', note: '' }] : [])
  ]
  const columns = days.map((day) => {
    const now = rows.filter((row) => row.day === day)
    const parts = series.map((each) => ({ ...each, apps: now.filter(({ version }) => (each.id === null ? !isShown.has(version) : version === each.id)).reduce((sum, { apps }) => sum + apps, 0) }))
    return { day, parts: parts.filter(({ apps }) => apps > 0), all: parts.reduce((sum, { apps }) => sum + apps, 0) }
  })
  const every = Math.ceil(days.length / 7)
  return `<ul class="legend">${series.map(({ label, tone, note }) => `<li><i class="${tone}"></i>${text(label)}${note}</li>`).join('')}</ul>
<div class="plot"><div class="lines" aria-hidden="true"><span>100%</span><span>50%</span><span>0%</span></div>
<ol class="columns">${columns.map((column, index) => columnHTML(column, noun, (days.length - 1 - index) % every === 0)).join('')}</ol></div>`
}

const dayWords = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' })

function columnHTML({ day, parts, all }, noun, hasLabel) {
  const name = dayWords.format(new Date(day))
  const share = (apps) => `${Math.round((apps / all) * 100)}%`
  const said = all === 0 ? 'nothing counted' : `${all} ${noun(all)}. ${parts.map(({ label, apps, note }) => `${label}${note}: ${share(apps)}`).join(', ')}`
  const bars = parts.map(({ tone, apps }) => `<b class="${tone}" style="flex-grow:${apps}"></b>`).join('')
  const tip = `<div class="tip" aria-hidden="true"><strong>${name}</strong>${all === 0 ? '<p>Nothing counted</p>' : `${parts.map(({ label, tone, apps }) => `<p><i class="${tone}"></i>${text(label)}<em>${share(apps)}</em></p>`).join('')}<p class="sum">${all} ${noun(all)}</p>`}</div>`
  return `<li tabindex="0" aria-label="${text(`${name}: ${said}`)}">${bars}${hasLabel ? `<u aria-hidden="true">${name}</u>` : ''}${tip}</li>`
}
