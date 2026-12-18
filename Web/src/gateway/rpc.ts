/**
 * What the model needs of a gateway's socket: one JSON-RPC call. `GatewayLink` is the real one;
 * tests pass fakes. Every call about a session carries its `profile` (canonical-protocol.md).
 */
export interface RPC {
  request<T>(method: string, params?: Record<string, unknown>, timeoutMs?: number): Promise<T>
}
