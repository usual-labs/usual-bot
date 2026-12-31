// What she does in each scene of an update. Every move is a pure function of time and starts where it
// ends, so any frame can be drawn on its own and every loop is seamless. player.js goes from one scene
// to another, drawing.js draws it.
//
// Everything is staged for the avatar: a circle filling the icon's 1024 px square. At `zoom` 1 she fills
// it as the logo does, which leaves no room beside her, so a scene with something to show has her step back.
//
// Units: degrees for angles, the icon's pixels for distances (y up for jumps and hands).

export const TAU = Math.PI * 2
export const clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x))
export const sin = (t, period, phase = 0) => Math.sin(TAU * (t / period + phase))
export const EASE = {
  io: t => (t < 0.5 ? 4 * t ** 3 : 1 - (2 - 2 * t) ** 3 / 2),
  out: t => 1 - (1 - t) ** 3,
  in: t => t ** 3,
  back: t => 1 + 2.7 * (t - 1) ** 3 + 1.7 * (t - 1) ** 2,
  lin: t => t,
}
/** Keyframes: [time, value, ease into it]. */
export function kf(t, ...keys) {
  if (t <= keys[0][0]) return keys[0][1]
  for (let i = 1; i < keys.length; i++) {
    const [t1, v1, e = 'io'] = keys[i], [t0, v0] = keys[i - 1]
    if (t < t1) return v0 + (v1 - v0) * EASE[e]((t - t0) / (t1 - t0))
  }
  return keys.at(-1)[1]
}
/** 0 → 1 → 0 around `at`. */
export const bump = (t, at, before = 0.1, after = 0.1) =>
  t < at ? clamp(1 - (at - t) / before) ** 2 * (3 - 2 * clamp(1 - (at - t) / before))
    : clamp(1 - (t - at) / after) ** 2 * (3 - 2 * clamp(1 - (t - at) / after))
export const blinks = (t, ...at) => 1 - Math.max(0, ...at.map(a => bump(t, a, 0.09, 0.13)))
export const mix = (a, b, k) => a + (b - a) * k
export const pop = (t, a, b, inn = 0.28, out = 0.2) => kf(t, [a, 0], [a + inn, 1, 'back'], [b, 1], [b + out, 0, 'in'])

export const REST = {
  zoom: 1, panX: 0, panY: 0,                     // how far back she stands in the circle, and where
  jump: 0, sq: 1,                                // the whole figure: hop, squash
  bodyY: 0, bodyRoll: 0,
  headX: 0, headY: 0, yaw: 0, pitch: 0, roll: 0, // yaw + to the viewer's right, pitch + down
  eyeX: 0, eyeY: 0, open: 1, lid: 1, wide: 1, happy: 0, shut: 0, cross: 0,
  slip: 0,
  // hands float beside the bust: x across (+ the viewer's right), y up from its base, z towards us.
  // `s` is size, 0 hidden; onMug and onBox (0 to 1) put a hand on the mug or the parcel
  lx: -98, ly: 360, lz: 395, lr: 0, ls: 0, onMugL: 0, onBoxL: 0,
  rx: 420, ry: 330, rz: 300, rr: 0, rs: 0, onMugR: 0, onBoxR: 0,
  // props, 0 hidden to 1 in place, each followed by what only shows with it
  zeds: 0, zed: [0, 0, 0], wet: 0, drop: 0,
  grip: 0, // 1 while her hands are on something that isn't above
  mug: 0, sip: 0, steam: 0, wisp: [0, 0, 0], box: 0, boxX: 0, boxY: 0, boxR: 0, chute: 0,
  bolt: 0, boltR: 0, puzzle: 0, puzzleAt: null, party: 0, partyAt: null,
}

export const breathe = (t, D, n, amt = 1) => {
  const b = sin(t, D / n)
  return { headY: -4 * b * amt, sq: 1 + 0.006 * b * amt }
}

/** Where a free hand has to be, at the desk's depth, to show at a point of the drawing. */
export const reach = (h, x, y) => { const a = (x - 290.6) / 0.848; return { [h + 'x']: a, [h + 'y']: (1126.6 + 0.0737 * a - y) / 0.99, [h + 'z']: 395 } }

const both = (l, r, how = {}) => ({ ls: 1, rs: 1, ...reach('l', ...l), ...reach('r', ...r), grip: 1, ...how })

export const MOVES = {
  waiting: {
    D: 6,
    at: t => ({
      ...breathe(t, 6, 2),
      open: blinks(t, 1.1, 3.95, 4.2),
      yaw: kf(t, [2.1, 0], [2.6, 10], [3.7, 10], [4.3, 0]),
      roll: kf(t, [2.1, 0], [2.7, 2.5], [3.7, 2.5], [4.4, 0]),
      eyeX: kf(t, [2.0, 0], [2.25, 0.7], [3.6, 0.7], [3.9, 0]),
    }),
  },
  failed: {
    D: 4.4,
    at: t => {
      const k = kf(t, [0.2, 0], [0.34, 1, 'out'], [3.3, 1], [3.8, 0])
      const dizzy = Math.exp(-1.1 * Math.max(0, t - 0.3)) * clamp((t - 0.3) / 0.05)
      return {
        zoom: 0.79, panX: -8, cross: kf(t, [0.2, 0], [0.3, 1], [2.5, 1], [2.62, 0]), open: blinks(t, 2.6, 3.6),
        bolt: pop(t, 0.14, 1.7, 0.2), boltR: 14 * sin(t - 0.3, 0.22) * dizzy,
        headX: 24 * dizzy * Math.sin((t - 0.3) * 17) * k, roll: 8 * dizzy * Math.sin((t - 0.3) * 17 + 0.5) * k - 5 * kf(t, [1.2, 0], [1.9, 1], [3.3, 1], [3.9, 0]),
        yaw: kf(t, [2.3, 0], [2.6, -10], [2.85, 8], [3.1, -8], [3.35, 0]),
        slip: k, headY: 16 * k, pitch: 9 * k, sq: 1 - 0.035 * k + 0.004 * sin(t, 2.2), eyeY: 0.6 * k,
        wet: 1, drop: clamp((t - 1.5) / 1.8),
      }
    },
  },
  asleep: {
    D: 6,
    at: t => {
      const b = sin(t, 3)
      return {
        zoom: 0.8, panX: -4, shut: 1, sq: 1 + 0.016 * b, headY: 20 - 9 * b, pitch: 13 - 3 * b, roll: -8 + 1.4 * b, yaw: -4,
        zeds: 1, zed: [0, 1, 2].map(i => (t / 6 * 2 + i / 3) % 1), bodyRoll: -0.6 * b,
      }
    },
  },
  tea: {
    D: 9,
    at: t => {
      const sip = kf(t, [1.5, 0], [2.4, 1], [3.7, 1], [4.6, 0]), sigh = kf(t, [4.2, 0], [4.9, 1], [5.9, 1], [6.8, 0]), dream = kf(t, [6.1, 0], [6.8, 1], [7.7, 1], [8.5, 0])
      return {
        zoom: 0.8, panX: 124, headY: -4 * sin(t, 3) + 7 * sigh, sq: 1 + 0.006 * sin(t, 3) - 0.014 * sigh,
        mug: 1, sip, steam: 1 - 0.9 * sip, wisp: [0, 1, 2].map(i => (t / 3 + i / 3) % 1),
        ls: 1, rs: 1, onMugL: 1, onMugR: 1, lr: 62, rr: -6,
        yaw: -7 + 2 * sip + 20 * dream + 5 * sigh, pitch: 6 - 11 * sip - 14 * dream + 2.5 * bump(t, 2.95, 0.3, 0.35), roll: -2 + 4 * sip - 5 * sigh + 5 * dream,
        eyeX: -0.8 + 1.5 * dream, eyeY: 0.7 - 1.5 * dream, open: blinks(t, 0.75, 6.0, 7.95),
        shut: kf(t, [2.1, 0], [2.24, 1], [4.3, 1], [4.42, 0]), happy: kf(t, [4.3, 0], [4.42, 1], [5.86, 1], [5.98, 0]),
      }
    },
  },
  parcel: {
    D: 5.6,
    at: t => {
      const CATCH = 2, SPOT = 160, down = clamp(t / CATCH), land = t - CATCH, swing = Math.sin(t * 3.3 + 0.6) * (1 - EASE.io(clamp((t - 1.3) / 0.7)))
      const hug = kf(t, [2.3, 0], [2.85, 1]), away = kf(t, [4.25, 0], [4.85, 1, 'in']), rock = kf(t, [2.8, 0], [3.1, 1], [3.9, 1], [4.3, 0]) * sin(t - 2.8, 0.75)
      const give = land < 0 ? 0 : 46 * Math.exp(-5 * land) * Math.sin(land * 11) // her hands give as it lands
      const x = SPOT + 40 * swing, y = -400 + 1158 * (down - 0.06 * Math.sin(down * TAU)), bx = x + (400 - SPOT) * hug + 9 * rock, by = y + give + 74 * hug + 400 * away
      const near = kf(t, [2.3, 0], [3.0, 1], [4.5, 1], [5.5, 0]) // she steps up to it
      const ready = kf(t, [1.05, 0], [1.6, 1]), close = kf(t, [1.86, 0], [2.02, 1])
      const hand = side => { const p = [mix(SPOT, bx, close) + side * mix(130, 116, close), mix(790 + 14 * (1 - ready), by + 32, close)]; return reach(side < 0 ? 'l' : 'r', ...p) }
      return {
        zoom: 0.79 + 0.03 * near, panX: 146 - 98 * near,
        box: kf(t, [0, 0], [0.1, 1], [4.86, 1], [4.96, 0]), boxX: bx, boxY: by, boxR: -7 * swing * (1 - hug) + 3 * rock, chute: kf(t, [2.0, 1], [2.45, 0, 'lin']),
        ...hand(-1), ...hand(1), ls: kf(t, [1.0, 0], [1.3, 1, 'back'], [4.86, 1], [4.96, 0]), rs: kf(t, [1.08, 0], [1.38, 1, 'back'], [4.86, 1], [4.96, 0]), onBoxL: close, onBoxR: close,
        lr: mix(-30, 0, close), rr: mix(30, 0, close),
        sq: 1 - 0.045 * bump(t, 2.12, 0.1, 0.24) - 0.02 * bump(t, 2.9, 0.12, 0.2) + 0.006 * sin(t, 2.8), headY: 0.35 * give - 4 * sin(t, 2.8) + 6 * hug * (1 - away),
        yaw: kf(t, [0, 0], [0.5, -10], [2.3, -10], [2.9, -3], [4.3, -3], [5.2, 0]), pitch: kf(t, [0, 0], [0.45, -13], [0.9, -12], [2.05, 7], [2.4, 6], [2.9, 8], [4.0, 8], [4.7, 10], [5.4, 0]),
        roll: kf(t, [0, 0], [0.5, -4], [2.2, -1], [2.8, 0], [4.4, 0]) + 5 * rock, bodyRoll: 1.6 * rock,
        eyeX: kf(t, [0, 0], [0.28, -0.75], [2.3, -0.75], [2.7, -0.2], [4.9, -0.2], [5.3, 0]), eyeY: kf(t, [0, 0], [0.28, -1], [0.8, -1], [2.0, 1, 'lin'], [4.9, 1], [5.3, 0]),
        wide: 1 + 0.12 * kf(t, [0.2, 0], [0.45, 1, 'out'], [1.6, 1], [2.1, 0]), happy: kf(t, [2.55, 0], [2.67, 1], [4.2, 1], [4.32, 0]), open: blinks(t, 0.14, 5.25),
      }
    },
  },
  puzzle: {
    D: 5.4,
    at: t => {
      const up = kf(t, [0, 0], [0.5, 1, 'out']), low = 420 * (1 - up) + 420 * kf(t, [4.35, 0], [4.9, 1, 'in']), hit = bump(t, 2.42, 0.05, 0.42), bonk = bump(t, 0.98, 0.06, 0.24)
      const apart = kf(t, [0.62, 1], [0.95, 0.3, 'in'], [1.25, 1.05], [2.0, 1.05], [2.4, 0, 'in'], [5.0, 0], [5.3, 1]), turn = kf(t, [1.4, 90], [1.95, 0, 'back'], [5.0, 0], [5.3, 90]), glad = kf(t, [2.55, 0], [2.67, 1], [4.2, 1], [4.32, 0])
      const rock = kf(t, [2.7, 0], [3, 1], [4.0, 1], [4.4, 0]) * sin(t - 2.7, 0.8), ax = 312 - 40 * apart + 9 * rock, bx = 507 + 40 * apart + 9 * rock - 6 * bonk, y = 834 + low
      return {
        ...breathe(t, 5.4, 2, 0.5), zoom: 0.82, panX: 60, puzzle: 1, puzzleAt: { ax, ay: y - 2 * rock, ar: 2 * rock, bx, by: y + 2 * rock - 16 * bump(t, 1.68, 0.3, 0.3), seen: kf(t, [0, 0], [0.06, 1], [4.92, 1], [5.0, 0]), br: turn + 2 * rock, hit },
        ...both([ax - 98, y + 12], [bx + 106, y + 22 - 20 * bump(t, 1.68, 0.3, 0.3)], { lr: 6, rr: -6 - 40 * bump(t, 1.62, 0.25, 0.35) }), ls: kf(t, [0, 0], [0.2, 1], [4.9, 1], [4.95, 0]), rs: kf(t, [0, 0], [0.2, 1], [4.9, 1], [4.95, 0]),
        headY: 5 * bonk - 7 * hit + 4 * sin(t, 2.7), headX: 5 * bonk, sq: 1 - 0.02 * bonk + 0.02 * hit, pitch: kf(t, [0, 0], [0.45, 8], [4.7, 8], [5.3, 0]) - 5 * hit, yaw: kf(t, [0, 0], [0.45, -4], [1.1, -4], [1.4, 7], [2.1, 7], [2.5, 0]),
        roll: kf(t, [0.98, 0], [1.4, 9], [2.0, 9], [2.4, 0]) + 4 * rock, eyeX: kf(t, [0, 0], [0.35, 0], [1.05, 0], [1.25, 0.7], [2.1, 0.7], [2.4, 0]), eyeY: kf(t, [0, 0], [0.3, 1], [4.8, 1], [5.2, 0]),
        wide: 1 + 0.18 * kf(t, [0.95, 0], [1.02, 1], [1.3, 0]), happy: glad, open: blinks(t, 0.1, 1.34, 5.25),
      }
    },
  },
  party: {
    D: 5,
    at: t => {
      const bang = 0.55, tug = kf(t, [0.42, 0], [bang, 1], [2, 1], [3, 0]), arm = kf(t, [0.05, 0], [0.4, 1, 'back'], [3.8, 1], [4.6, 0]), kick = bump(t, bang + 0.05, 0.05, 0.4), hold = kf(t, [0.05, 0], [0.3, 1], [3.4, 1], [3.7, 0]), glad = kf(t, [0.74, 0], [0.86, 1], [4.1, 1], [4.22, 0])
      const x = 214 + 20 * kick, y = 960 - 90 * arm + 26 * kick
      return {
        ...breathe(t, 5, 2, 0.5), zoom: 0.75, panX: 96, party: 1, partyAt: { x, y, r: -30 + 7 * kick + 4 * glad * sin(t, 0.9), pop: hold, hat: pop(t, 0.02, 4.5, 0.36), hit: kick, t: clamp(t - bang, 0, 3) },
        ls: hold, rs: kf(t, [0.05, 0], [0.3, 1], [1.5, 1], [1.8, 0]), grip: 1, ...reach('l', x - 50, y - 52), ...reach('r', x + 60 + 130 * tug, y + 6 + 14 * tug), lr: -10, rr: -20,
        jump: 40 * bump(t, 0.86, 0.2, 0.2) + 22 * bump(t, 1.28, 0.18, 0.18), sq: 1 - 0.04 * kick - 0.03 * bump(t, 1.08, 0.05, 0.12), yaw: -7 + 5 * kick, pitch: -4 - 4 * glad + 5 * kick, roll: 6 * kick + 4 * glad * sin(t, 1), eyeX: -0.5, eyeY: -0.6 * glad,
        shut: kf(t, [0.4, 0], [0.5, 1], [0.74, 1], [0.86, 0]), happy: glad, open: blinks(t, 4.5),
      }
    },
  },
}
/** Every channel but the hair, `t` seconds into a state (any value; it wraps). */
export function raw(id, t) {
  const { D, at } = MOVES[id]
  return { ...REST, ...at(((t % D) + D) % D) }
}

/** Adds where the hair swings: it follows the head late. `act(now)` is any acting over time. */
export function hair(act, now) {
  const p = act(now), a = act(now - 0.13), b = act(now - 0.27), late = k => 0.6 * (p[k] - a[k]) + 0.4 * (a[k] - b[k])
  p.lag = clamp(0.9 * late('roll') + 0.35 * late('yaw') + 0.12 * late('headX'), -9, 9)
  p.float = clamp(0.05 * late('jump') - 0.25 * late('headY'), -12, 12) // the hem lifts as she drops
  return p
}

/** Everything a rig needs to draw one state's loop at `t`. */
export const pose = (id, t) => hair(x => raw(id, x), t)
