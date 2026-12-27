/** Whether iOS lets the app notify. Read again when you come back, as only its own Settings change it after the first answer. */
import { AppState } from 'react-native'
import { Observable } from '@/model/observable'
import { watch } from '@/model/watch/watch'
import { native } from '../../modules/notification-answers'

class NotificationPermission extends Observable {
  state: 'notDetermined' | 'denied' | 'authorized' | null = null

  constructor() {
    super()
    AppState.addEventListener('change', (state) => state === 'active' && void this.read())
  }

  async read() {
    const state = (await native?.permission?.()) ?? null
    if (state === this.state) return
    this.state = state
    this.changed()
  }

  /** iOS asks you once; later it answers by itself. */
  async ask() {
    const isOn = await native?.allow()
    watch('notifications.asked', { ok: isOn })
    await this.read()
  }

  /** The first time you're signed in, as the Mac and iPhone apps do. */
  async askFirst() {
    await this.read()
    if (this.state === 'notDetermined') await this.ask()
  }
}

export const permission = new NotificationPermission()
