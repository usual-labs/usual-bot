/** Starts the app once it has what the app before it kept (`move.ts`), which is only the first time. */
import { AppState } from 'react-native'
import { safeWords, watch } from '@/model/watch/watch'
import { native } from '../../modules/old-app'
import type { KeptText } from '../phone/keptText'
import { KeychainState } from '../phone/signIns'
import { doneKey, move } from './move'

/** `start` reads what's kept as it loads, so none of it may have loaded before. */
export function beginWith(start: () => void) {
  const text = localStorage as unknown as KeptText
  if ((native?.state() ?? 'none') === 'none') {
    text.removeItem(doneKey)
    return start()
  }
  // Read from the phone just now, so it's really there: the old things can go.
  if (text.getItem(doneKey) !== null) {
    start()
    return void native!.clear().then(() => text.removeItem(doneKey)).catch((error: unknown) => watch('problem.move_clear', { words: safeWords(error) }))
  }
  void moveIn(text).then(start)
}

async function moveIn(text: KeptText) {
  for (;;) {
    try {
      // Locked since it started, and there may be nothing to bring.
      if (native!.state() === 'none') return
      await move(JSON.parse(await native!.read()), { signIns: new KeychainState(), text })
      return
    } catch (error) {
      watch('problem.move', { words: safeWords(error), app: AppState.currentState })
      // In front of you it starts without, and the next start tries again.
      if (AppState.currentState === 'active') return
    }
    await opened()
  }
}

const opened = () =>
  new Promise<void>((resolve) => {
    const heard = AppState.addEventListener('change', (state) => {
      if (state !== 'active') return
      heard.remove()
      resolve()
    })
  })
