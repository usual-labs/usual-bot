/**
 * Port of HermesKit/Gateway/JSONValue.swift's accessors: the gateway's JSON read the way the Swift
 * reads it. A value of the wrong type is missing, never coerced: `int` takes whole numbers only,
 * `str` strings only.
 */
export type JSONObject = Record<string, unknown>

export function isObject(value: unknown): value is JSONObject {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

/** `value[key]`, or `undefined` when `value` isn't an object. */
export function field(value: unknown, key: string): unknown {
  return isObject(value) ? value[key] : undefined
}

/** The value at a path of keys, as Swift's `value["a"]?["b"]`. */
export function at(value: unknown, ...keys: string[]): unknown {
  let current = value
  for (const key of keys) current = field(current, key)
  return current
}

export function str(value: unknown): string | undefined {
  return typeof value === 'string' ? value : undefined
}

export function int(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isInteger(value) ? value : undefined
}

export function num(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isFinite(value) ? value : undefined
}

export function bool(value: unknown): boolean | undefined {
  return typeof value === 'boolean' ? value : undefined
}

export function obj(value: unknown): JSONObject | undefined {
  return isObject(value) ? value : undefined
}

/**
 * A string that holds a JSON object, as that object; anything else as it is
 * (`JSONValue.unwrappingObjectString`). Some tool results arrive that way, as an interrupted
 * `terminal` call's `{"output", "exit_code", "error"}` did.
 */
export function unwrappingObjectString(value: unknown): unknown {
  if (typeof value !== 'string' || !value.startsWith('{')) return value
  try {
    const parsed: unknown = JSON.parse(value)
    return isObject(parsed) ? parsed : value
  } catch {
    return value
  }
}

/** An array's elements, or none. */
export function rows(value: unknown): unknown[] {
  return Array.isArray(value) ? value : []
}

/** The string unless it's empty or only whitespace. */
export function nonBlank(text: string | null | undefined): string | undefined {
  return text && text.trim() ? text : undefined
}

/** Swift's `trimmingCharacters(in: .whitespacesAndNewlines)`. */
export function trimmed(text: string): string {
  return text.trim()
}

/** Deep equality for JSON values, as Swift's `JSONValue ==`. */
export function sameJSON(lhs: unknown, rhs: unknown): boolean {
  if (lhs === rhs) return true
  if (Array.isArray(lhs) && Array.isArray(rhs)) return lhs.length === rhs.length && lhs.every((value, index) => sameJSON(value, rhs[index]))
  if (isObject(lhs) && isObject(rhs)) {
    const keys = Object.keys(lhs).filter((key) => lhs[key] !== undefined)
    const other = Object.keys(rhs).filter((key) => rhs[key] !== undefined)
    return keys.length === other.length && keys.every((key) => sameJSON(lhs[key], rhs[key]))
  }
  return false
}

/** A random ID, as Swift's `UUID().uuidString`. */
export function uuid(): string {
  if (typeof globalThis.crypto.randomUUID === 'function') return globalThis.crypto.randomUUID().toUpperCase()
  // A page served without HTTPS has no `randomUUID`, which only secure contexts get.
  const bytes = globalThis.crypto.getRandomValues(new Uint8Array(16))
  bytes[6] = (bytes[6] & 0x0f) | 0x40
  bytes[8] = (bytes[8] & 0x3f) | 0x80
  const hex = [...bytes].map((byte) => byte.toString(16).padStart(2, '0')).join('')
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`.toUpperCase()
}
