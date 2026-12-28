/**
 * View ▸ Graphics Memory, a test: how much memory each page may draw ahead with. Chromium works its own
 * allowance out from the screen, about 1.5 GB on a 5K one, and fills some of it on every fast scroll and
 * change of chat. Too little shows blanks. A page reads it once as it starts, so a choice restarts the app.
 */
export const graphicsChoices = ['normal', 'less', 'least'] as const
export type GraphicsChoice = (typeof graphicsChoices)[number]

const screenful = 54 // MB, a full window on a 5K screen
const caps: Record<GraphicsChoice, number | null> = { normal: null, less: 256, least: 3 * screenful }

/** From the settings file, so anything else is Normal. */
export const graphicsChoice = (saved: unknown): GraphicsChoice => graphicsChoices.find((choice) => choice === saved) ?? 'normal'

/** In MB, or null for Chromium's own. */
export const graphicsCap = (choice: GraphicsChoice): number | null => caps[choice]
