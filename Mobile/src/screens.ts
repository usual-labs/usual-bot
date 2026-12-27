export type Screens = {
  Chats: undefined
  Chat: { id: string; name: string }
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
}
