/**
 * The demo's snoozes, pauses and notification rules, as Demo.swift's Work gateway has them. The
 * web's Work has no Scout, so Tutor, which has nothing waiting, is both the snoozed Bot (until
 * tomorrow morning, so the Snoozed list shows) and the paused one (since this morning). Swift's
 * Ledger, just back from a snooze, is left out: Ops' running reply is newer, so it wouldn't move.
 * Atlas is muted for an hour, Tutor notifies only when it needs you, and Ledger not at all. Home
 * has none of these.
 */
import { registerDemo } from '@/demo/registry'
import { pausesOf } from '@/model/bots/pauses'
import { alertsOf } from '@/model/notifications/alertRules'
import { snoozeEnd, snoozesOf } from '@/model/sidebar/snoozes'

registerDemo((model, { scene, now }) => {
  if (scene !== 'work') return
  snoozesOf(model).showDemo({ tutor: snoozeEnd('tomorrow', now) })
  pausesOf(model).showDemo({ tutor: { since: now - 5 * 3_600_000, heldRoutines: [], isSettled: true, isOnGateway: true } })
  alertsOf(model).showDemo({
    atlas: { level: 'all', muted: true, until: now + 3_600_000 },
    tutor: { level: 'needs_you', muted: false },
    ledger: { level: 'none', muted: false }
  })
})
