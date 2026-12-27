import type { MessageRef } from '@/features/shell/messageRef'

/** A file on the gateway, by path. */
export interface GatewayFile {
  path: string
  gatewayId: string
  profile: string | null
  sessionId: string | null
}

export type Screens = {
  Chats: undefined
  /** A Bot's chat or a room; `item` is a message to go to, and `link` one a link named. */
  Chat: { id: string; name: string; item?: number; link?: MessageRef }
  NotificationTest: undefined
  Trials: undefined
  Tailscale: undefined
  PhoneAccess: undefined
  Moving: undefined
  Call: { id: string; name: string }
  /** A file a message names, or one that's on this phone already. */
  File: GatewayFile | { uri: string; name: string }
  /** Pictures full size, kept beside it (`files/gallery.ts`). */
  Pictures: { id: number }
  /** A Bot's computer or its browser. */
  Computer: { id: string; name: string }
  Browser: { id: string; name: string }
  /** What's on it is kept beside it (`kit/pages.tsx`). */
  Page: { id: number }
  Sheet: { id: number; fits: boolean; isFull?: boolean }
}
