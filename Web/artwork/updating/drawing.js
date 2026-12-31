// The mark as a flat paper puppet: traced layers that slide, turn and squash.
import { ART, EYES } from './art.js'

const INK = '#212021', WHITE = '#fefefe', GREY = '#b3b3b3'
const AMBER = '#ff9f0a', RED = '#ff453a', GLASS = '#cfe3ff'
const BOX = [0, 0, 1024, 1024] // the avatar's square, in the icon's pixels; what's to be seen stays in the circle it holds

const S = 24 // the mark's own line weight
const p = (id, fill) => `<path fill="${fill}" fill-rule="evenodd" d="${ART[id]}"/>`
const line = (d, w = S, c = INK) => `<path d="${d}" fill="none" stroke="${c}" stroke-width="${w}" stroke-linecap="round" stroke-linejoin="round"/>`
const shape = (d, fill = WHITE, w = S) => `<path d="${d}" fill="${fill}" stroke="${INK}" stroke-width="${w}" stroke-linejoin="round" stroke-linecap="round"/>`
const g = (id, inner, attr = '') => `<g id="${id}"${attr}>${inner}</g>`

// Her own space (x across, y up, z towards us) onto the page, matching the drawing's three-quarter view.
const proj = (x, y, z) => {
  const zw = x * 0.53 + z * 0.848
  return [500 + x * 0.848 - z * 0.53, 1080 - y * 0.99 + zw * 0.139]
}
const HAND = 'M-44 44C-60 6 -56 -44 -20 -62C20 -78 52 -50 51 -4C51 6 50 12 48 20C60 4 84 2 90 18C96 36 72 58 46 72C18 88 -34 82 -44 44Z'
const eye = ([x, y, rx, ry, a], i) => `<g transform="translate(${x} ${y}) rotate(${(a - 90).toFixed(1)})">` + g('eye' + i,
  g('dot' + i, `<ellipse rx="${rx}" ry="${ry}" fill="${INK}"/>`) +
  g('happy' + i, line('M-27 12C-20 -22 20 -22 27 12', 17)) +
  g('shut' + i, line('M-27 -4C-16 14 16 14 27 -4', 15)) +
  g('cross' + i, line('M-20 -22L20 22M20 -22L-20 22', 16))) + '</g>'

// the mug's rim is around 0,-72, and its handle to her far side
const MUG = 'M-80 -72V40C-80 70 -60 86 -30 86H30C60 86 80 70 80 40V-72Z', HANDLE = 'M-84 -34C-150 -44 -152 44 -80 36'
// the parcel under its parachute
const HEM = 'M-168 -226C-150 -250 -78 -250 -60 -226C-40 -248 40 -248 60 -226C78 -250 150 -250 168 -226', CANOPY = `${HEM}C168 -350 90 -412 0 -412C-90 -412 -168 -350 -168 -226Z`

const KRAFT = '#e6b77a', LIGHT = '#cfcfd4'
const PIVOT = {
  rim: [0, -72], chute: [0, -70],
  cam: [512, 1024], root: [540, 1080], headA: [490, 850], headB: [490, 850], body: [540, 1080], tail1: [225, 745], tail2: [285, 850], tail3: [330, 880],
  mass: [690, 330], band: [430, 110], cup: [727, 650], hlDome: [360, 320],
}

const idsIn = markup => [...markup.matchAll(/ id="([^"]+)"/g)].map(m => m[1])
// ---- what she handles, in two scenes of its own: { <where>: markup, place(what it's doing, how present it is, her pose, put) }
const rays = (r0, r1, n, from, to, c, w) => line([...Array(n)].map((_, i) => {
  const a = (from + (to - from) * i / (n - 1)) * Math.PI / 180, at = r => `${(r * Math.cos(a)).toFixed(1)} ${(r * Math.sin(a)).toFixed(1)}`
  return `M${at(r0)}L${at(r1)}`
}).join(''), w, c)
const flash = (r0, r1, n, from, to, c = AMBER) => rays(r0, r1, n, from, to, INK, 38) + rays(r0, r1, n, from, to, c, 16)
const each = (n, f) => [...Array(n)].map((_, i) => f(i)).join('')
/** What an entry of `at` is moved by, once it has started leaving. */
const sink = on => 420 * (1 - on) ** 2

const side = (n, turn) => { // from one corner to the next; n 1 with a knob, -1 with a hole
  const a = turn * Math.PI / 2, at = (x, y) => `${(x * Math.cos(a) - y * Math.sin(a)).toFixed(1)} ${(x * Math.sin(a) + y * Math.cos(a)).toFixed(1)}`, y = d => -84 - d * n
  return n ? `L${at(-20, -84)}C${at(-10, y(12))} ${at(-36, y(16))} ${at(-36, y(36))}C${at(-36, y(74))} ${at(36, y(74))} ${at(36, y(36))}C${at(36, y(16))} ${at(10, y(12))} ${at(20, -84)}L${at(84, -84)}` : `L${at(84, -84)}`
}
const piece = (...n) => `M-84 -84${n.map(side).join('')}Z`
const PUZZLE = {
  front: g('pieceB', shape(piece(0, 0, 0, 1), KRAFT)) + g('pieceA', shape(piece(1, -1, 0, 0), LIGHT)) + g('snap', flash(118, 168, 5, -140, -40)),
  place(v, on, q, put) {
    put('pieceA', v.ax, v.ay + sink(on), v.ar, 1.16, 1.16, v.seen); put('pieceB', v.bx, v.by + sink(on), v.br, 1.16, 1.16, v.seen)
    put('snap', (v.ax + v.bx) / 2, v.ay - 16 + sink(on), 0, 0.8 + 0.25 * (1 - v.hit), undefined, v.hit)
  },
}

const BITS = 26
const PARTY = {
  hat: g('cone', shape('M-96 20L6 -214L104 6C50 34 -40 40 -96 20Z', KRAFT) + line('M-62 -56C-20 -36 30 -40 66 -62M-30 -132C-10 -120 16 -122 34 -136', 16, WHITE) + `<circle cx="6" cy="-216" r="32" fill="${AMBER}" stroke="${INK}" stroke-width="20"/>`),
  front: g('popper', g('blast', `<g transform="translate(0 -250)">${flash(74, 176, 5, -150, -30)}</g>`) + shape('M-24 0L-100 -236C-50 -262 50 -262 100 -236L24 0Z', KRAFT) + shape('M-40 -50L-62 -118C-30 -106 30 -106 62 -118L40 -50C20 -42 -20 -42 -40 -50Z', AMBER, 16) + shape('M-100 -236C-50 -262 50 -262 100 -236C50 -208 -50 -208 -100 -236Z', INK) + line('M0 6V70', 12)),
  over: each(BITS, i => g('bit' + i, [`<path d="M-22 -13H22V13H-22Z" fill="${[AMBER, KRAFT, GREY][i % 3]}" stroke="${INK}" stroke-width="8" stroke-linejoin="round"/>`, `<circle r="17" fill="${[KRAFT, AMBER][i % 2]}" stroke="${INK}" stroke-width="8"/>`, line('M-26 0C-18 -22 -6 22 6 0C14 -18 22 0 28 6', 16, [AMBER, INK][i % 2])][i % 3 === 0 ? 0 : i % 4 === 1 ? 1 : i % 5 === 2 ? 2 : 0])),
  place(v, on, q, put) {
    const pit = 13 * Math.tanh(q.pitch / 13), yaw = 15 * Math.tanh(q.yaw / 20)
    put('cone', 292 + yaw * 0.7, 118 + pit * 0.6, -14, v.hat * on); put('popper', v.x, v.y, v.r, v.pop * on); put('blast', 0, 0, 0, 0.8 + 0.25 * (1 - v.hit), undefined, v.hit)
    const T = v.t
    for (let i = 0; i < BITS; i++) { // thrown up, held back by the air, then fluttering down
      const k = (i * 0.618) % 1, a = (-158 + 142 * ((i * 0.7548 + 0.2) % 1)) * Math.PI / 180, r = (260 + 640 * k) * (1 - Math.exp(-3.4 * T)), fall = 150 * T * T * (0.6 + 0.5 * k)
      const x = 250 + r * Math.cos(a) * 1.05 + 20 * Math.sin(T * 5 + i) * T, y = 640 + r * Math.sin(a) * 0.84 + fall
      put('bit' + i, x, y, (T * (220 + 200 * k) + i * 50) * (i % 2 ? 1 : -1) % 360, 1.6, 0.7 + 0.9 * Math.abs(Math.cos(T * (4 + 3 * k) + i)), T > 0 ? Math.min(1, T * 16, (3 - T) * 2) * on : 0)
    }
  },
}
PUZZLE.ids = idsIn(PUZZLE.front); PARTY.ids = idsIn(PARTY.hat + PARTY.front + PARTY.over)

const HIDDEN = [0, 0, 0, 0, 0, 0]

/** The whole figure, props and all, at rest. */
export function markup() {
  const zeds = [0, 1, 2].map(i => g('zed' + i, line('M-34 -40L34 -40L-34 40L34 40', 26)))
  return g('cam', g('root',
    g('headA', g('hairBack', p('hair_back', INK)) + g('far', p('far_ink', INK) + p('far_grey', GREY)) +
      g('tail3', p('tail3', INK)) + g('tail1', p('tail1', INK) + p('tail1_hl', WHITE)) + g('tail2', p('tail2', INK) + p('tail2_hl', WHITE))) +
    g('body', p('body_ink', INK) + p('body_white', WHITE)) +
    g('headB',
      g('faceInk', p('face_ink', INK)) + p('neck', WHITE) +
      g('face', p('face', WHITE) + g('eyes', EYES.map(eye).join(''))) +
      g('dome', p('dome', INK) + g('hlDome', p('hl_dome', WHITE))) +
      g('mass', p('mass', INK) + p('hl_mass', WHITE)) +
      g('band', p('band_ink', INK) + p('band', WHITE)) +
      g('cup', p('yoke', WHITE) + p('cup_ink', INK) + p('disc', GREY) + p('disc_mark', INK)) +
      g('drop', shape('M0 -50C22 -14 34 4 34 22C34 42 18 54 0 54C-18 54 -34 42 -34 22C-34 4 -22 -14 0 -50Z', GLASS, 18)) + PARTY.hat) +
    [0, 1, 2].map(i => g('wisp' + i, line('M0 46C-26 22 26 -4 0 -28C-14 -42 -10 -54 0 -64', 19, GREY))).join('') +
    g('mug', line(HANDLE, S + 34) + line(HANDLE, 14, GREY) + shape(MUG, GREY) + g('rim', `<ellipse cx="0" cy="-72" rx="80" ry="21" fill="${AMBER}" stroke="${INK}" stroke-width="${S}"/>`)) +
    g('box', g('chute', line('M-168 -226L-84 -70M168 -226L84 -70M-60 -226L-34 -76M60 -226L34 -76', 12) + shape(CANOPY) + `<path fill="${AMBER}" d="M-60 -226C-40 -248 40 -248 60 -226C62 -330 34 -400 0 -400C-34 -400 -62 -330 -60 -226Z"/>` + line('M-60 -226C-62 -330 -34 -404 0 -404C34 -404 62 -330 60 -226', 16) + line(HEM)) +
      shape('M-108 -74H108V84H-108Z', KRAFT) + line('M-108 -30H108', 16) + line('M0 -8V52M-28 26L0 54L28 26', 22)) +
    PUZZLE.front + PARTY.front + g('handL', `<g transform="scale(-1 1)">${shape(HAND)}</g>`) + g('handR', shape(HAND)),
  )) + zeds.join('') +
    g('bolt', shape('M22 -110L-64 14L-6 14L-26 108L66 -26L8 -26Z', RED)) + PARTY.over
}

const mix = (a, b, k) => a + (b - a) * k

/** Every moving layer's place in a pose from player.js: { id: [x, y, turn, scaleX, scaleY, opacity] }. */
export function place(q) {
  const f = {}
  const set = (id, x = 0, y = 0, r = 0, sx = 1, sy = sx, o = 1) => { f[id] = [x, y, r, sx, sy, o] }
  const yaw = 15 * Math.tanh(q.yaw / 20), pit = 13 * Math.tanh(q.pitch / 13)
  const sx = 1 + (1 - q.sq) * 0.7
  set('cam', q.panX, q.panY, 0, q.zoom); set('root', 0, -q.jump, 0, sx, q.sq)
  set('headA', q.headX, q.headY, q.roll); set('headB', q.headX, q.headY, q.roll)
  set('body', 0, q.bodyY, q.bodyRoll)

  // nearer layers slide further as she turns or nods
  set('hairBack', -yaw * 0.2, pit * 0.4)
  set('far', -yaw * 1.7, pit * 0.2 + q.slip * 26, 0)
  const sway = -q.lag
  set('tail1', -yaw * 0.35, 0, sway * 1.5 + q.float * 0.9); set('tail2', -yaw * 0.25, 0, sway * 1.1 + q.float * 0.6); set('tail3', 0, 0, sway * 0.6)
  set('faceInk', yaw * 1.15, pit * 1.1); set('face', yaw * 1.15, pit * 1.1)
  set('eyes', yaw * 1.75 + q.eyeX * 15, pit * 1.7 + q.eyeY * 13)
  set('dome', yaw * 0.75, pit * 0.75); set('hlDome', yaw * 0.9, pit * 0.7, 0, 1, 1 - pit * 0.006)
  set('mass', yaw * 0.15, pit * 0.15, sway * 0.8 - q.float * 0.12)
  const cx = yaw * 1.15, cy = pit * 0.25 + q.slip * 30
  set('band', 0, q.slip * 22 - pit * 0.2, -cx / 6.6 - q.slip * 4); set('cup', cx, cy, q.slip * 5)

  EYES.forEach((_, i) => {
    const alt = Math.max(q.happy, q.shut, q.cross)
    set('eye' + i, 0, 0, 0, q.wide)
    set('dot' + i, 0, 0, 0, alt > 0.5 ? 0 : 1, alt > 0.5 ? 0 : Math.max(0.15, q.open * q.lid * (1 - 2 * alt)))
    for (const k of ['happy', 'shut', 'cross']) set(k + i, 0, 0, 0, q[k] > 0.5 ? 1 : 0, q[k] > 0.5 ? Math.max(0.15, q.lid * (0.1 + 1.8 * (q[k] - 0.5))) : 0)
  })

  // hands: free, or on what they hold. In between, somewhere on the way.
  const between = (a, b, k) => [mix(a[0], b[0], k), mix(a[1], b[1], k)]
  const inHead = ([x, y]) => { const b = q.roll * Math.PI / 180, [ox, oy] = PIVOT.headB; return [ox + (x - ox) * Math.cos(b) - (y - oy) * Math.sin(b) + q.headX, oy + (x - ox) * Math.sin(b) + (y - oy) * Math.cos(b) + q.headY] }
  // the mug from where she holds it to her lips, where it goes with her head
  const tilt = 30 * q.sip, at = (o, a, x, y) => { const b = a * Math.PI / 180; return [o[0] + x * Math.cos(b) - y * Math.sin(b), o[1] + x * Math.sin(b) + y * Math.cos(b)] }
  const mug = between([146, 763], at(inHead([258 + yaw * 1.5, 664 + pit * 1.3]), tilt, -14, 74), q.sip); mug[1] += 470 * (1 - q.mug)
  set('mug', ...mug, tilt, Math.min(1, q.mug * 6)); set('rim', 0, 0, 0, 1, 1 - 0.7 * q.sip, Math.min(1, q.mug * 6))
  q.wisp.forEach((w, i) => set('wisp' + i, mug[0] + [-30, 34, 2][i] - 70 * w ** 1.5, mug[1] - 100 - 170 * w, 10 * Math.sin(w * 5 + i), 0.75 + 0.45 * w, undefined, q.steam * Math.min(1, w * 5, (1 - w) * 2.2)))
  const box = [q.boxX, q.boxY]
  set('box', ...box, q.boxR, q.box); set('chute', -90 * (1 - q.chute), 120 * (1 - q.chute), -60 * (1 - q.chute), 1 - 0.4 * (1 - q.chute), 0.25 + 0.75 * q.chute, Math.min(1, q.chute * 3, q.box))

  const hand = (h, side, loose) => { // [how much, where, turned with it]
    const all = [[q['onMug' + h], at(mug, tilt, ...(side < 0 ? [-34, 104] : [94, 34])), tilt], [q['onBox' + h], at(box, q.boxR, 116 * side, 32), q.boxR]]
    const free = 1 - all.reduce((n, [k]) => n + k, 0), sum = i => all.reduce((n, [k, p]) => n + k * p[i], free * loose[i]), l = h.toLowerCase()
    set('hand' + h, sum(0), sum(1), q[l + 'r'] + all.reduce((n, [k, , r = 0]) => n + k * r, 0), q[l + 's'])
  }
  hand('L', -1, proj(q.lx, q.ly, q.lz))
  hand('R', 1, proj(q.rx, q.ry, q.rz))

  q.zed.forEach((z, i) => set('zed' + i, 740 + 62 * Math.sin(z * 3.1), 395 - 232 * z, -8 + 16 * Math.sin(z * 6), q.zeds * (0.45 + 0.85 * z), undefined, Math.min(1, z * 6, (1 - z) * 5)))
  set('bolt', 760, 264, 12 + q.boltR, 1.12 * q.bolt)
  set('drop', 205 - 10 * q.drop, 330 + 330 * q.drop ** 2, 8, q.wet * Math.min(1, q.drop * 6), undefined, Math.min(1, (1 - q.drop) * 5))
  for (const [show, on, what] of [[PUZZLE, q.puzzle, q.puzzleAt], [PARTY, q.party, q.partyAt]]) {
    for (const id of show.ids) f[id] = HIDDEN
    if (on > 0) show.place(what, on, q, (id, x = 0, y = 0, r = 0, sx = 1, sy = sx, o = 1) => set(id, x, y, r, sx, sy, o * Math.min(1, on * 4)))
  }
  return f
}

/** Draws into an <svg> and returns `draw(pose)`. */
export function drawing(svg) {
  svg.setAttribute('viewBox', BOX.join(' '))
  const prefix = 'p' + Math.random().toString(36).slice(2, 7) + '-'
  svg.innerHTML = markup().replace(/ id="/g, ` id="${prefix}`)
  const el = {}
  svg.querySelectorAll('[id]').forEach(e => { el[e.id.slice(prefix.length)] = e })
  return q => {
    const f = place(q)
    for (const id in f) {
      const [x, y, r, sx, sy, o] = f[id], e = el[id], [ox, oy] = PIVOT[id] || [0, 0]
      if (Math.abs(sx) < 1e-3 || o < 1e-3) { e.style.display = 'none'; continue }
      e.style.display = ''
      e.setAttribute('transform', `translate(${(x + ox).toFixed(2)} ${(y + oy).toFixed(2)}) rotate(${r.toFixed(2)}) scale(${sx.toFixed(4)} ${sy.toFixed(4)}) translate(${-ox} ${-oy})`)
      if (o < 1) e.setAttribute('opacity', o.toFixed(3)); else e.removeAttribute('opacity')
    }
  }
}
