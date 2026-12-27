/**
 * A link in a message as the SwiftUI app draws one: a small icon for its kind, then a short label
 * ("#128", "docs.example.com/write"). A pull request's or an issue's state colours the icon. Its
 * Bot's own Hermes says how it stands; nothing is asked of the page itself.
 */
import * as Clipboard from 'expo-clipboard'
import { useContext, useEffect, useMemo, useState } from 'react'
import { Linking } from 'react-native'
import { announce } from '@/components/announce'
import { trackedIn } from '@/features/thread/replyLinks'
import { safeLink } from '@/features/thread/textLinks'
import { type InlineLink, inlineLink, linkSpoken } from '@/model/chat/inlineLink'
import { demoTrackedStatus, trackedKey, type TrackedLinkStatus, type TrackedState } from '@/model/chat/trackedLink'
import { trackedLinks } from '@/model/chat/trackedLinkStore'
import { GatewayStore } from '@/model/gateway/store'
import { Observable, useModel } from '@/model/observable'
import { safeWords, watch } from '@/model/watch/watch'
import { native } from '../../modules/phone-parts'
import { Files } from '../files/source'
import { showSheet } from '../kit/Menu'
import { icon } from '../kit/symbols'
import { scheme } from '../linkText'
import type { Theme } from '../theme'

GatewayStore.onWipe((gateway) => trackedLinks.forget(gateway))

const stateSymbols: Record<TrackedState, string> = {
  open: 'arrow.triangle.pull',
  draft: 'arrow.triangle.pull',
  closed: 'arrow.triangle.pull',
  merged: 'arrow.triangle.merge',
  triage: 'circle',
  unstarted: 'circle',
  backlog: 'circle.dashed',
  started: 'circle.lefthalf.filled',
  completed: 'checkmark.circle.fill',
  canceled: 'xmark.circle.fill'
}
const kindSymbols: Record<InlineLink['kind'], string> = { page: 'globe', issue: 'smallcircle.filled.circle', pullRequest: 'arrow.triangle.pull', linearIssue: 'circle' }

export interface LinkLook {
  label: string
  symbol: string
  color: string
  /** A pull request's is a little heavier. */
  isBold: boolean
  /** What VoiceOver says for the icon. */
  spoken: string | null
}

/** By `trackedKey`: how each pull request and issue a message links to stands. */
export type LinkStates = ReadonlyMap<string, TrackedLinkStatus>
const unknown: LinkStates = new Map()

/** `null` for a link that keeps its words: mail, a file, or words too long to be one piece. */
export function linkLook(url: string, words: string, states: LinkStates, theme: Theme): LinkLook | null {
  const link = inlineLink(url, words)
  if (!link) return null
  const status = link.tracked ? (states.get(trackedKey(link.tracked)) ?? null) : null
  const state = status?.state ?? null
  const color = state === 'open' ? theme.openLink : state === 'merged' || state === 'completed' ? theme.merged : state === 'closed' ? theme.danger : state === 'started' ? theme.inProgress : theme.secondary
  return { label: link.label, symbol: state ? stateSymbols[state] : kindSymbols[link.kind], color, isBold: link.kind === 'pullRequest', spoken: linkSpoken(link, status) }
}

/** Asked once a message is near the screen, which is when it's drawn, and again when the gateway is back. */
export function useLinkStates(text: string): LinkStates {
  const source = useContext(Files)
  const { gatewayId = null, profile = null, isDemo = false, isOnline = false } = source ?? {}
  const links = useMemo(() => (text.includes('://') ? trackedIn(text) : []), [text])
  const known = () => {
    const found = new Map<string, TrackedLinkStatus>()
    for (const { link } of links) {
      const status = isDemo ? demoTrackedStatus(link) : gatewayId && profile ? trackedLinks.kept(link, gatewayId, profile) : null
      if (status) found.set(trackedKey(link), status)
    }
    return found.size > 0 ? found : unknown
  }
  const [states, setStates] = useState<LinkStates>(known)
  useEffect(() => {
    if (links.length === 0) return
    setStates(known())
    if (isDemo || !gatewayId || !profile || !isOnline) return
    let left = false
    for (const { link } of links) {
      void trackedLinks.status(link, gatewayId, profile).then((status) => {
        if (!left && status) setStates((before) => (before.get(trackedKey(link)) === status ? before : new Map(before).set(trackedKey(link), status)))
      })
    }
    return () => {
      left = true
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [links, gatewayId, profile, isOnline, isDemo])
  return states
}

// MARK: The icons

/** Text takes a picture only from a file, so each symbol is drawn into one, once. */
class LinkIcons extends Observable {
  private files = new Map<string, string | null>()

  /** `null` until it's drawn, and where it can't be. */
  file(symbol: string, isBold: boolean): string | null {
    const name = `${symbol} ${isBold}`
    const known = this.files.get(name)
    if (known !== undefined) return known
    this.files.set(name, null)
    native?.drawSymbol?.(symbol, 24, isBold).then(
      (uri) => {
        this.files.set(name, uri)
        this.changed()
      },
      (error: unknown) => watch('problem.symbol', { symbol, words: safeWords(error) })
    )
    return null
  }
}

export const linkIcons = new LinkIcons()
export const useLinkIcons = (): LinkIcons => useModel(linkIcons)

// MARK: What a tap and a hold do

export function openLink(url: string) {
  const link = safeLink(url)
  // A link to the app itself opens here, whichever Usual Bot has its type.
  if (link) void Linking.openURL(link.replace(/^usualbot(?:desktop)?:/i, `${scheme}:`))
}

export function holdLink(url: string) {
  const link = safeLink(url)
  if (!link) return
  showSheet(
    [
      { kind: 'item', label: 'Open Link', icon: icon('safari'), onSelect: () => openLink(link) },
      { kind: 'item', label: 'Copy Link', icon: icon('doc.on.doc'), onSelect: () => void Clipboard.setStringAsync(link).then(() => announce('Copied')) }
    ],
    link.replace(/^(https?:\/\/|mailto:)/, '')
  )
}
