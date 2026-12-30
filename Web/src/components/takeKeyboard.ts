/**
 * Runs `focus`, which takes the keyboard. An open menu holds on to it, and gives it back to where it opened as it goes:
 * what was chosen in one (Reply, a new side chat or terminal) waits for that, or it would lose the keyboard again.
 */
export function takeKeyboard(focus: () => void) {
  const isMenuUp = () => document.querySelector('[role=menu]') !== null
  if (!isMenuUp()) return focus()
  // A menu that stays, such as one opened since, isn't waited for.
  const until = performance.now() + 1000
  const look = () => {
    if (!isMenuUp()) return void setTimeout(focus, 20)
    if (performance.now() < until) requestAnimationFrame(look)
  }
  requestAnimationFrame(look)
}
