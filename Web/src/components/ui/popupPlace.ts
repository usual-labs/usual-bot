export interface PopupPlace {
  left: number
  width: number
  top: number
}

const space = 12
/** Less than this between the name and the buttons, and a pill's words would be cut too short. */
const leastWidth = 300
const pillHeight = 36

/** In a chat's bar between its name and its buttons, or under the bar when they leave too little. `bar` is `null` where there's none. */
export function besideName(bar: Element | null, windowWidth = window.innerWidth): PopupPlace {
  const name = bar?.firstElementChild?.getBoundingClientRect()
  const buttons = bar?.lastElementChild?.getBoundingClientRect()
  if (!bar || !name || !buttons) return { left: space, width: windowWidth - 2 * space, top: 62 }
  const left = name.right + space
  const width = buttons.left - space - left
  const all = bar.getBoundingClientRect()
  if (width < leastWidth) return { left: all.left, width: all.width, top: all.bottom + 8 }
  return { left, width, top: all.top + (all.height - pillHeight) / 2 }
}
