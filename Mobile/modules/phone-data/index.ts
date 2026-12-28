import { type NativeModule, requireOptionalNativeModule } from 'expo'

export type PhoneKind = 'calendar' | 'reminders' | 'contacts' | 'location' | 'health' | 'healthLog' | 'alarms'
export type Permission = 'notAsked' | 'allowed' | 'denied'

/** One a Bot set, as it's told of it. */
export interface PhoneAlarm {
  id: string
  label: string
  kind: 'alarm' | 'timer'
  state: string
  /** ISO 8601. None for one that repeats. */
  rings_at?: string
  /** 24-hour HH:MM, and the days it repeats on. */
  time?: string
  weekdays?: string[]
}

export interface PhoneCalendar {
  id: string
  title: string
  writable: boolean
}

declare class PhoneData extends NativeModule<Record<never, never>> {
  /** For `health`, `allowed` is only that iOS has asked: it never says what you left out. */
  permissions(): Promise<Record<PhoneKind, Permission>>
  /** iOS asks once; later it's what you chose then. */
  ask(kind: PhoneKind): Promise<Permission>
  calendars(): Promise<PhoneCalendar[]>
  /** The Health categories there are to read, by Hermes Mobile's names. */
  healthMetrics(): string[]
  /** The ones you let the app log. */
  healthLogs(): Promise<string[]>
  /** JSON: a `PhoneAlarm[]`, soonest first. */
  alarms(profile: string): Promise<string>
  cancelAlarm(id: string, profile: string): Promise<boolean>
  /** `args` and the result are JSON, as Hermes Mobile's requests and answers have them. */
  run(operation: string, args: string, grants: string[], calendarIds: string[], profile: string, inForeground: boolean): Promise<string>
}

/** `null` in the tests, and in a build from before it was added. */
export const native = requireOptionalNativeModule<PhoneData>('PhoneData')
