export type Screens = {
  Chats: undefined
  /** A Bot's chat or a room; `item` is a message to go to. */
  Chat: { id: string; name: string; item?: number }
  NotificationTest: undefined
  Trials: undefined
  Tailscale: undefined
  PhoneAccess: undefined
  Moving: undefined
  Call: { id: string; name: string }
  /** A file a message names, on the gateway. */
  File: { path: string; gatewayId: string; profile: string; sessionId: string | null }
  /** A Bot's computer or its browser. */
  Computer: { id: string; name: string }
  Browser: { id: string; name: string }
  /** What's on it is kept beside it (`kit/pages.tsx`). */
  Page: { id: number }
  Sheet: { id: number; fits: boolean }
}
