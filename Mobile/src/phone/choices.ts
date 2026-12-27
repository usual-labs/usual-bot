/** What's chosen on this phone and nowhere in the shared logic. */
import { local } from '@/lib/storage'
import { Observable } from '@/model/observable'
import type { EngineName } from '../call/current'

const keys = { xPosts: 'linkPreviews', call: 'trial.callEngine' } as const

class PhoneChoices extends Observable {
  /** A link to a post on X shows the post. X is asked for it, from here. */
  get showsXPosts(): boolean {
    return local.get(keys.xPosts) !== '0'
  }

  set showsXPosts(shows: boolean) {
    local.set(keys.xPosts, shows ? null : '0')
    this.changed()
  }

  /** What a call runs on; `null` asks at each call. */
  get callEngine(): EngineName | null {
    const kept = local.get(keys.call)
    return kept === 'device' || kept === 'gateway' || kept === 'live' ? kept : null
  }

  set callEngine(engine: EngineName | null) {
    local.set(keys.call, engine)
    this.changed()
  }
}

export const phoneChoices = new PhoneChoices()
