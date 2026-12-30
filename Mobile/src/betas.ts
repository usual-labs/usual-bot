/**
 * Whether this iPhone gets versions that aren't out for everyone yet. Our server is told with each check for
 * updates (`Services/updates`), by a word Expo keeps and sends along.
 */
import * as Updates from 'expo-updates'
import { safeWords, watch } from '@/model/watch/watch'

const key = 'usual-bot.betas'

export const getsBetas = () => localStorage.getItem(key) === 'on'

export function setGetsBetas(isOn: boolean) {
  watch('choice.set', { choice: 'betas', on: isOn })
  if (isOn) localStorage.setItem(key, 'on')
  else localStorage.removeItem(key)
}

/** Before a check. Expo asks twice, for what there is and to get it, so the word stays there. */
export const sayBetas = () => Updates.setExtraParamAsync('channel', getsBetas() ? 'beta' : null).catch((error: unknown) => watch('problem.betas', { words: safeWords(error) }))
