import type { DesktopVoice } from '../../../Web/shared/desktopSpeech.js'

/** The helper's lines (Desktop/helper/Sources/HelperCore/Lines.swift), as they arrive on its standard output. */
export interface HelperReply {
  id?: number
  event?: string
  ok?: boolean
  why?: string
  step?: string
  secure?: boolean
  app?: string
  pid?: number
  window?: number
  text?: string
  accessibility?: boolean
  inputMonitoring?: boolean
  optionSpaceTaken?: boolean
  canAsk?: boolean
  touchID?: boolean
  ms?: number
  token?: number
  hears?: boolean
  speech?: string
  words?: string
  endsUtterance?: boolean
  ended?: boolean
  domain?: string
  code?: number
  reason?: string
  /** Base64. */
  pcm?: string
  rate?: number
  language?: string
  languages?: Array<{ tag: string; name: string }>
  voices?: DesktopVoice[]
  memory?: number[]
}

/** Cuts what was read into whole lines and reads each; what isn't JSON is left out. */
export class HelperLines {
  private rest = ''

  add(text: string): HelperReply[] {
    const parts = (this.rest + text).split('\n')
    this.rest = parts.pop() ?? ''
    return parts.flatMap((line) => {
      try {
        const value = JSON.parse(line) as unknown
        return value && typeof value === 'object' && !Array.isArray(value) ? [value as HelperReply] : []
      } catch {
        return []
      }
    })
  }
}
