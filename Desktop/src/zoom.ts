/** View ▸ Zoom: the app's own, remembered, in the steps a browser uses. */
export const zoomSteps = [0.67, 0.75, 0.8, 0.9, 1, 1.1, 1.25, 1.5, 1.75, 2] as const

/** The nearest step: a level saved by an older build, or edited by hand, still lands on one. */
export function nearestStep(factor: number): number {
  if (!Number.isFinite(factor)) return 1
  return zoomSteps.reduce((best, step) => (Math.abs(step - factor) < Math.abs(best - factor) ? step : best), 1)
}

export function zoomedIn(factor: number): number {
  const at = nearestStep(factor)
  return zoomSteps.find((step) => step > at) ?? at
}

export function zoomedOut(factor: number): number {
  const at = nearestStep(factor)
  return [...zoomSteps].reverse().find((step) => step < at) ?? at
}
