import { type NativeModule, requireOptionalNativeModule } from 'expo'

export interface KnownBot {
  gateway: string
  gatewayName: string
  id: string
  name: string
}

/** What the share sheet left for a Bot. Times are milliseconds since 1970. */
export interface SharedItem {
  id: string
  gateway: string
  chat: string
  name: string
  text: string
  files: Array<{ name: string; uri: string }>
  /** Files the Keychain didn't give back. */
  lost: number
  opened: number
  sent: number
  memoryMB: number
}

declare class ShareBox extends NativeModule<Record<never, never>> {
  /** The Bots the share sheet and Siri offer. `true` when they changed. */
  keepBots(bots: KnownBot[]): Promise<boolean>
  take(): Promise<SharedItem[]>
}

/** `null` in the tests, and in a build from before it was added. */
export const native = requireOptionalNativeModule<ShareBox>('ShareBox')
