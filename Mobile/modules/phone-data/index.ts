import { type NativeModule, requireOptionalNativeModule } from 'expo'

export type PhoneKind = 'calendar' | 'reminders' | 'contacts' | 'location'
export type Permission = 'notAsked' | 'allowed' | 'denied'

export interface PhoneCalendar {
  id: string
  title: string
  writable: boolean
}

declare class PhoneData extends NativeModule<Record<never, never>> {
  permissions(): Promise<Record<PhoneKind, Permission>>
  /** iOS asks once; later it's what you chose then. */
  ask(kind: PhoneKind): Promise<Permission>
  calendars(): Promise<PhoneCalendar[]>
  /** `args` and the result are JSON, as Hermes Mobile's requests and answers have them. */
  run(operation: string, args: string, grants: string[], calendarIds: string[], inForeground: boolean): Promise<string>
}

/** `null` in the tests, and in a build from before it was added. */
export const native = requireOptionalNativeModule<PhoneData>('PhoneData')
