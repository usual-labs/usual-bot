/**
 * Port of HermesKit/Share/ShareTargets.swift's `ShareRanking`: how often you message each Bot and
 * room lately, for the share sheet's order. Each message adds one, and the total halves every two
 * weeks, so a Bot you used to message a lot gives way.
 */
import { local } from '@/lib/storage'
import type { GatewayModel } from '@/model/gateway/GatewayModel'
import { GatewayStore } from '@/model/gateway/store'

const halfLifeMs = 14 * 24 * 3_600_000
/** Below this (one message about two months ago) a chat isn't one you message. */
const floor = 0.05

export type Ranking = Record<string, { score: number; last: number }>

function scoreOf(ranking: Ranking, id: string, now: number): number {
  const entry = ranking[id]
  const score = entry ? entry.score * 0.5 ** (Math.max(0, now - entry.last) / halfLifeMs) : 0
  return score >= floor ? score : 0
}

/** `ranking` after a message to `id`. */
export function ranked(ranking: Ranking, id: string, now = Date.now()): Ranking {
  const next = { ...ranking, [id]: { score: scoreOf(ranking, id, now) + 1, last: now } }
  return Object.fromEntries(Object.entries(next).filter(([key]) => scoreOf(next, key, now) > 0))
}

/** `contacts` with the ones you message most first; the rest keep their order after them. */
export function mostMessagedFirst<Item extends { id: string }>(contacts: readonly Item[], ranking: Ranking, now = Date.now()): Item[] {
  // `sort` keeps the order of equals.
  return [...contacts].sort((one, other) => scoreOf(ranking, other.id, now) - scoreOf(ranking, one.id, now))
}

const key = (gatewayId: string) => `shareRanking.${gatewayId}`

export function savedRanking(gatewayId: string): Ranking {
  try {
    const raw: unknown = JSON.parse(local.get(key(gatewayId)) ?? '{}')
    if (typeof raw !== 'object' || raw === null) return {}
    return Object.fromEntries(Object.entries(raw as Ranking).filter(([, entry]) => Number.isFinite(entry?.score) && Number.isFinite(entry?.last)))
  } catch {
    return {}
  }
}

/** Counts what you send on `gateway`. Returns the way to stop. */
export function followRanking(gateway: GatewayModel): () => void {
  const save = (ranking: Ranking) => local.set(key(gateway.id), JSON.stringify(ranking))
  const stops = [
    gateway.events.on('sent', (id) => save(ranked(savedRanking(gateway.id), id))),
    gateway.events.on('agentForgotten', (id) => {
      const { [id]: _gone, ...rest } = savedRanking(gateway.id)
      save(rest)
    }),
    gateway.events.on('agentMoved', ({ from, to }) => {
      const { [from]: moved, ...rest } = savedRanking(gateway.id)
      if (moved) save({ ...rest, [to]: moved })
    })
  ]
  return () => stops.forEach((stop) => stop())
}

GatewayStore.onWipe((gatewayId) => local.set(key(gatewayId), null))
