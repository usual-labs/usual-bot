/**
 * Port of HermesKit/Screen/DemoDesktop.swift: a made-up Linux desktop for the demo's computer, and
 * a made-up page for its browser, as rectangles drawn on a canvas.
 */

/** One filled rectangle, colour as `[red, green, blue]`. */
export interface DemoRect {
  x: number
  y: number
  width: number
  height: number
  rgb: [number, number, number]
}

export interface DemoPicture {
  width: number
  height: number
  rects: DemoRect[]
}

// Swift fills in BGR; the colours here are the same, turned round.
const fill = (x: number, y: number, width: number, height: number, [b, g, r]: [number, number, number]): DemoRect => ({ x, y, width, height, rgb: [r, g, b] })

function window(rects: DemoRect[], x: number, y: number, width: number, height: number, title: [number, number, number], body: [number, number, number]) {
  rects.push(fill(x + 6, y + 8, width, height, [20, 15, 10]))
  rects.push(fill(x, y, width, height, body))
  rects.push(fill(x, y, width, 32, title))
  for (let dot = 0; dot < 3; dot++) rects.push(fill(x + width - 84 + dot * 26, y + 10, 12, 12, [150, 150, 150]))
}

/** The demo's computer: a desktop with a browser window and a terminal. */
export function demoDesktop(width = 1440, height = 900): DemoPicture {
  const rects: DemoRect[] = []
  // Wallpaper: dusk blue fading down, in bands.
  for (let row = 0; row < height; row += 4) {
    const t = row / height
    rects.push(fill(0, row, width, 4, [Math.round(150 - 60 * t), Math.round(90 - 40 * t), Math.round(40 - 20 * t)]))
  }
  rects.push(fill(0, 0, width, 28, [32, 30, 28]))
  ;[12, 44, 76].forEach((x, index) => rects.push(fill(x, 6, 22, 16, index === 0 ? [230, 170, 80] : [120, 120, 120])))
  rects.push(fill(width - 92, 9, 80, 10, [200, 200, 200]))
  window(rects, 120, 80, 860, 600, [238, 238, 238], [255, 255, 255])
  // A page: address bar, heading, lines of text and a button.
  rects.push(fill(140, 122, 820, 26, [245, 243, 241]))
  rects.push(fill(180, 190, 360, 22, [40, 40, 40]))
  for (let line = 0; line < 9; line++) rects.push(fill(180, 240 + line * 26, line % 3 === 2 ? 420 : 680, 10, [190, 190, 190]))
  rects.push(fill(180, 500, 150, 40, [255, 123, 110]))
  window(rects, 760, 420, 600, 380, [60, 58, 56], [34, 30, 28])
  for (let line = 0; line < 10; line++) {
    rects.push(fill(784, 470 + line * 28, [220, 380, 300, 460, 180][line % 5]!, 10, line % 4 === 0 ? [140, 220, 120] : [210, 210, 210]))
  }
  return { width, height, rects }
}

/** The demo's browser: a site header, a search form and three results. */
export function demoPage(width = 1440, height = 820): DemoPicture {
  const rects: DemoRect[] = [fill(0, 0, width, height, [255, 255, 255]), fill(0, 0, width, 64, [120, 70, 30]), fill(48, 22, 140, 20, [255, 255, 255]), fill(48, 104, 520, 30, [40, 40, 40])]
  ;[48, 380, 712].forEach((x, index) => {
    rects.push(fill(x, 164, 300, 48, [245, 243, 241]))
    rects.push(fill(x + 16, 184, [120, 150, 90][index]!, 10, [150, 150, 150]))
  })
  rects.push(fill(1044, 164, 160, 48, [110, 123, 255]))
  for (let row = 0; row < 3; row++) {
    const y = 252 + row * 150
    rects.push(fill(48, y, width - 96, 126, [250, 249, 248]))
    rects.push(fill(72, y + 26, 260, 18, [60, 60, 60]))
    rects.push(fill(72, y + 62, 520, 10, [190, 190, 190]))
    rects.push(fill(72, y + 84, 380, 10, [190, 190, 190]))
    rects.push(fill(width - 228, y + 40, 140, 44, [110, 123, 255]))
  }
  return { width, height, rects }
}

/** The picture as an image address, drawn on a canvas; `null` where there's no canvas (tests). */
export function paintDemo(picture: DemoPicture): string | null {
  if (typeof document === 'undefined') return null
  const canvas = document.createElement('canvas')
  canvas.width = picture.width
  canvas.height = picture.height
  const context = canvas.getContext('2d')
  if (!context) return null
  for (const rect of picture.rects) {
    context.fillStyle = `rgb(${rect.rgb.join(' ')})`
    context.fillRect(rect.x, rect.y, rect.width, rect.height)
  }
  return canvas.toDataURL('image/png')
}
