import { type NativeModule, requireOptionalNativeModule } from 'expo'

export interface KnownBot {
  gateway: string
  gatewayName: string
  id: string
  name: string
  isRoom: boolean
}

/** What the share sheet left for a Bot. Times are milliseconds since 1970. */
export interface SharedItem {
  id: string
  gateway: string
  chat: string
  name: string
  text: string
  files: Array<{ name: string; uri: string }>
  /** Files that weren't there any more. */
  lost: number
  opened: number
  sent: number
  memoryMB: number
}

/** One Bot or room on the widgets. */
export interface GlanceChat {
  id: string
  name: string
  /** `#RRGGBB`. */
  tint: string
  isRoom: boolean
  status: string
  /** How many things it waits on you for; 0 while working. */
  count: number
}

export interface Glance {
  isSignedIn: boolean
  isOnline: boolean
  waiting: GlanceChat[]
  working: GlanceChat[]
}

declare class ShareBox extends NativeModule<Record<never, never>> {
  /** The Bots and rooms the share sheet and Siri offer. `true` when they changed. */
  keepBots(bots: KnownBot[]): Promise<boolean>
  take(): Promise<SharedItem[]>
  /** What the widgets show, and every Bot's picture as files, for light and for dark, which notifications of `gateway` have too. `true` when it changed. */
  keepGlance(glance: Glance, pictures: Record<string, [light: string, dark: string]>, gateway: string, dark: boolean): Promise<boolean>
}

/** `null` in the tests, and in a build from before it was added. */
export const native = requireOptionalNativeModule<ShareBox>('ShareBox')
