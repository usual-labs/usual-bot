import { type NativeModule, requireOptionalNativeModule } from 'expo'

declare class RealPush extends NativeModule<Record<never, never>> {
  /** `null` when this copy isn't signed for Apple's notifications. */
  environment(): 'sandbox' | 'production' | null
  /** Apple's name for this install. */
  register(): Promise<string>
  /** What the notification extension reads: `device`, `gateways` or `badge`. */
  kept(account: string): Promise<string | null>
  keep(account: string, text: string | null): Promise<boolean>
  /** `false` when this copy has no App Group to keep it in. */
  keepPicture(gateway: string, bot: string, picture: string): Promise<boolean>
}

/** `null` in the tests, and in a build from before it was added. */
export const realPush = requireOptionalNativeModule<RealPush>('RealPush')
