// Goes from any scene to any other, at any moment, also halfway through going somewhere else.
//
// The new scene starts at once, and what's left of the old one is added on top and fades out: how far
// each channel was from where the new scene wants it, and how fast it was moving. So nothing is ever
// blended between two loops, nothing jumps, and a head that was turning keeps turning into its new
// pose. What can't be blended is hidden while it changes: she blinks when her eyes take another
// shape, props leave before others arrive, and a hand that both scenes show flies between them.
import { MOVES, bump, clamp, hair, kf, raw } from './moves.js'

/** 1 → 0, and 0 → 0 leaving at speed 1; both arrive at rest. */
const from = s => 1 - s ** 3 * (10 - 15 * s + 6 * s * s), speed = s => s - s ** 3 * (6 - 8 * s + 3 * s * s)
const ramp = (s, a, b) => { const x = clamp((s - a) / (b - a)); return x * x * (3 - 2 * x) }
const mix = (a, b, k) => a + (b - a) * k
const turn = d => ((d + 180) % 360 + 360) % 360 - 180

// `lead` is the share of the time a channel takes: her eyes get there before her head does, and she
// has stepped back before there's anything to show. A hand going from one place to another keeps up with that
const STAND = ['zoom', 'panX', 'panY'], BODY = [...STAND, 'jump', 'sq', 'bodyY', 'bodyRoll', 'headX', 'headY', 'yaw', 'pitch', 'roll', 'slip', 'lx', 'ly', 'lz', 'lr', 'rx', 'ry', 'rz', 'rr']
const FACE = ['eyeX', 'eyeY', 'wide', 'open'], HAND = { x: 0.65, y: 0.8 }
const lead = (k, keeps) => (k === 'open' ? 0.4 : FACE.includes(k) || STAND.includes(k) ? 0.65 : (keeps[k[0]] && k.length === 2 && HAND[k[1]]) || 1)
const SHAPES = ['happy', 'shut', 'cross']
const PROPS = {
  zeds: ['zed'], wet: ['drop'], mug: ['sip'], steam: ['wisp'], box: ['boxX', 'boxY', 'boxR', 'chute'],
  bolt: ['boltR'], puzzle: ['puzzleAt'], party: ['partyAt'],
}
const PHASED = ['zeds', 'wet', 'steam', 'box', 'puzzle', 'party'] // what floats by can't be blended
const HANDS = { l: ['onMugL', 'onBoxL'], r: ['onMugR', 'onBoxR'] } // what each is busy with
const BRINGS = { l: { onMugL: 'mug' }, r: { onMugR: 'mug' } } // what brings its own hand along, and takes it away
const SLIDES = { mug: 1 } // comes in from below; the rest pop up in place
const GONE = 0.42, STEP = 1e-3 // by then the old props have left and her eyes are closed

const brought = (h, q) => BRINGS[h][Object.keys(BRINGS[h]).find(k => q[k] > 0.5)]
const leave = (p, s) => (SLIDES[p] ? 1 - clamp(s / 0.5) ** 2 * (3 - 2 * clamp(s / 0.5)) : 1 - ramp(s, 0, GONE))
const enter = (p, s, a) => (SLIDES[p] ? kf(s, [a, 0], [1, 1, 'out']) : kf(s, [a, 0], [Math.min(1, a + 0.5), 1, 'back']))
/** From `a` to `b` without dipping between them, for something both scenes show. */
const hold = (a, b, s) => Math.max(a * (1 - ramp(s, 0.7, 1)), mix(a, b, ramp(s, 0, 0.3)))

/** What she does `now` (every channel but the hair), somewhere along a chain of changes. */
function acting(c, now) {
  const dt = now - c.began, s = dt / c.T
  if (!c.prev) return raw(c.id, c.phase + dt)
  if (dt < 0) return acting(c.prev, now)
  if (s >= 1) return raw(c.id, c.phase + dt)
  const b = raw(c.id, c.phase + dt), a = acting(c.prev, now), was = c.was, q = { ...b }

  for (const k in c.off) { const [x, v, w] = c.off[k], u = Math.min(1, dt / w); q[k] += x * from(u) + v * w * speed(u) }
  const dip = Math.sin(Math.PI * s) ** 2 // she gathers herself on the way
  q.headY += 9 * dip; q.pitch += 3 * dip; q.sq -= 0.018 * dip
  q.jump = Math.max(0, q.jump) // the ground stops a fall

  if (c.same) { q[c.same] = hold(was[c.same], b[c.same], s); q.lid = mix(was.lid, 1, ramp(s, 0, 0.3)) } else {
    const side = s < GONE ? was : b
    for (const k of SHAPES) q[k] = side[k]
    q.lid = s < GONE ? was.lid * (1 - ramp(s, 0.18, GONE)) : ramp(s, GONE, 0.74)
  }

  for (const p in PROPS) {
    const had = Math.min(a[p], was[p])
    if (c.stays[p]) { q[p] = hold(had, b[p], s); for (const k of PROPS[p]) q[k] = mix(was[k], b[k], ramp(s, 0, 0.5)); continue }
    const goes = had * leave(p, s) // one that can't just stay is gone before it comes again
    q[p] = Math.max(goes, b[p] * enter(p, s, was[p] > 0 ? 0.5 : 0.14))
    if (goes || !b[p] || (was[p] && s < GONE)) for (const k of PROPS[p]) q[k] = a[k]
  }
  for (const h in HANDS) {
    const size = h + 's', had = Math.min(a[size], was[size])
    if (c.keeps[h]) { // it lets go early, and goes to fetch what's next
      q[size] = hold(had, b[size], s)
      for (const k of HANDS[h]) q[k] = mix(was[k], b[k], was[k] > b[k] ? ramp(s, 0, 0.4) : ramp(s, 0.1, 0.62))
    } else if (was[size] && s < GONE) { // out of sight, a hand can change what it holds
      const with_ = brought(h, was)
      q[size] = had * (with_ ? clamp(leave(with_, s) * 6 - 0.4) : 1 - ramp(s, 0, GONE))
      for (const k of [...HANDS[h], h + 'r']) q[k] = was[k]
      if (was.grip) for (const k of 'xyzr') q[h + k] = a[h + k] // it goes with what it's on
    } else if (brought(h, b) && !was[size]) q[size] = clamp(q[brought(h, b)] * 6 - 0.4)
    else q[size] = b[size] * enter('', s, was[size] ? GONE : 0.14)
  }
  return q
}

/** Starts going to `id` at `now`: works out what's left over from what she was doing. */
function change(prev, id, now) {
  const was = acting(prev, now), before = acting(prev, now - STEP)
  const b = raw(id, 0)
  const far = (k, unit) => Math.abs(was[k] - b[k]) / unit
  const reach = h => (was[h + 's'] > 0.5 && b[h + 's'] > 0.5 ? far(h + 'x', 900) + far(h + 'y', 900) : 0)
  const T = 0.5 + 0.25 * Math.min(1, far('yaw', 60) + far('pitch', 50) + far('roll', 40) + far('jump', 200) + Math.max(reach('l'), reach('r')))
  const next = raw(id, STEP), end = raw(id, T), off = {}
  const keeps = { l: was.ls > 0.5 && end.ls > 0.9, r: was.rs > 0.5 && end.rs > 0.9 }
  for (const k of [...BODY, ...FACE]) {
    const pace = (was[k] - before[k] - next[k] + b[k]) / STEP
    let x = was[k] - b[k], v = FACE.includes(k) && !k.startsWith('eye') ? 0 : pace, w = T * lead(k, keeps)
    if (k === 'lr' || k === 'rr') x = turn(x)
    if (x * v < 0) w = Math.max(w * 0.6, Math.min(w, 2.5 * Math.abs(x / v))) // get there without overshooting
    if (Math.abs(x) > 1e-6 || Math.abs(v) > 1e-4) off[k] = [x, v, w]
  }
  const stays = Object.fromEntries(Object.keys(PROPS).map(p => [p, was[p] > 0 && end[p] > 0 && !PHASED.includes(p)]))
  for (const h in keeps) { // a hand that shows up is already where it should be, turned the right way
    if (!keeps[h]) delete off[h + 'r']
    if (was[h + 's'] < STEP) for (const k of 'xyz') delete off[h + k]
  }
  return {
    id, prev, began: now, phase: 0, T, was, off,
    same: SHAPES.find(k => was[k] > 0.5 && end[k] > 0.5), keeps, stays,
  }
}

/**
 * Plays scenes in a row. Times are seconds on any clock that only goes forward.
 *
 *   const her = player('waiting', now)
 *   her.to('tea', now)
 *   draw(her.at(now))   // every frame
 *
 * `phase`: how far into the first scene she starts.
 */
export function player(scene, now = 0, phase = 0) {
  let c = { id: scene, began: now, phase, T: 0 }
  const me = {
    to(id, now) {
      if (!MOVES[id]) throw new Error(`No scene called ${id}`)
      me.at(now)
      if (id !== c.id) c = change(c, id, now)
    },
    at(now) {
      for (let x = c; x?.prev; x = x.prev) if (now > x.began + x.T + 0.3) x.prev = null // the hair looks back 0.27 s
      return hair(t => acting(c, t), now)
    },
    /** Seconds until she has arrived. */
    left: now => Math.max(0, c.prev ? c.began + c.T - now : 0),
  }
  return me
}
