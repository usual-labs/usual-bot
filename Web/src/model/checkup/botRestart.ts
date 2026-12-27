/**
 * Port of HermesKit/Gateway/BotRestart.swift. The last sentence of every message the app drafts for
 * a Bot that installs, updates or repairs a plugin. A Bot can't restart the Hermes it runs on: under
 * a service manager its terminal refuses `hermes gateway restart`, and the restart route needs the
 * app's sign-in. So the person does, with `/restart` in the chat, which Usual Bot runs itself
 * (`threadRestart.ts`).
 */
export const askForRestart = 'You can’t restart Hermes yourself: when you’ve finished, ask me to send /restart here.'
