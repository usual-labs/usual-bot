// Her, for the update screen: the Mac imports this, and the iPhone shows it in a web page (Mobile/scripts/pages.mjs).
import { drawing } from './drawing.js'
import { player } from './player.js'

/** The moment that shows each scene best, for someone who has turned motion down. */
const STILL = { waiting: 0, parcel: 2.9, tea: 2.9, puzzle: 2.9, asleep: 1, party: 0.95, failed: 1 }

/** Draws her into `host`, `at` seconds into `scene`, until `stop()`. `to` changes the scene, at any moment. */
export function mount(host, scene, at = 0) {
  host.innerHTML = '<svg aria-hidden="true" style="display:block;width:100%;height:100%"></svg>'
  const draw = drawing(host.firstChild), calm = matchMedia('(prefers-reduced-motion: reduce)'), now = () => performance.now() / 1000
  const her = player(scene, now(), at)
  let frame = 0
  const tick = () => { draw(her.at(now())); frame = requestAnimationFrame(tick) }
  const begin = () => {
    cancelAnimationFrame(frame)
    if (calm.matches) draw(player(scene, 0, STILL[scene]).at(0))
    else tick()
  }
  calm.addEventListener('change', begin)
  begin()
  return {
    to(next) {
      if (next === scene) return
      her.to(next, now())
      scene = next
      if (calm.matches) begin()
    },
    stop() {
      cancelAnimationFrame(frame)
      calm.removeEventListener('change', begin)
      host.innerHTML = ''
    },
  }
}
