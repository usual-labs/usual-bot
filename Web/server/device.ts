/**
 * The device that dials the gateway, when it's the one in front of the person (Usual Bot Desktop);
 * `null` for a server elsewhere. Its own file because the iPhone trial has its own (`Mobile/standIns.js`).
 */
export const thisDevice: string | null = process.env.USUALBOT_DESKTOP === '1' ? 'this Mac' : null
