import Foundation

/// What a Bot can use on this iPhone, a kind at a time. iOS asks once for each.
public enum PhoneKind: String, CaseIterable, Codable, Sendable {
    case calendar, reminders, contacts, location
}

/// Whether iOS lets Usual Bot use a kind of data.
public enum PhonePermission: Equatable, Sendable {
    case notAsked
    case allowed
    /// Refused, or limited by Screen Time: only iOS Settings changes it.
    case denied
}

/// A calendar on this iPhone, as the Phone page lists it and the gateway is told.
public struct PhoneCalendar: Identifiable, Equatable, Sendable {
    public let id: String
    public let title: String
    public let writable: Bool

    public init(id: String, title: String, writable: Bool) {
        self.id = id
        self.title = title
        self.writable = writable
    }
}

/// One Bot's Phone access: its profile page's switches, kept on this device per gateway. The
/// gateway hears them as grants and a scope (Hermes Mobile's device registration), which it treats
/// as the truth: fewer grants cancel what's queued.
public struct PhoneChoices: Codable, Equatable, Sendable {
    public var readsCalendar = false
    public var addsEvents = false
    /// The calendars it may read and add to, by EventKit identifier.
    public var calendars: [String] = []
    public var readsReminders = false
    public var changesReminders = false
    public var contacts = false
    public var location = false

    public init(
        readsCalendar: Bool = false, addsEvents: Bool = false, calendars: [String] = [],
        readsReminders: Bool = false, changesReminders: Bool = false, contacts: Bool = false,
        location: Bool = false
    ) {
        self.readsCalendar = readsCalendar
        self.addsEvents = addsEvents
        self.calendars = calendars
        self.readsReminders = readsReminders
        self.changesReminders = changesReminders
        self.contacts = contacts
        self.location = location
    }

    /// Nothing switched on.
    public var isEmpty: Bool { kinds.isEmpty }

    /// The kinds with a switch on.
    public var kinds: Set<PhoneKind> {
        var kinds: Set<PhoneKind> = []
        if readsCalendar || addsEvents { kinds.insert(.calendar) }
        if readsReminders || changesReminders { kinds.insert(.reminders) }
        if contacts { kinds.insert(.contacts) }
        if location { kinds.insert(.location) }
        return kinds
    }

    /// Hermes Mobile's permission names for what's on and what iOS allows. Calendar grants need a
    /// chosen calendar too: the plugin drops them without one.
    func grants(allowed: (PhoneKind) -> Bool) -> [String] {
        var grants: [String] = []
        if allowed(.calendar), !calendars.isEmpty {
            if readsCalendar { grants.append("calendar.read") }
            if addsEvents { grants.append("calendar.write") }
        }
        if allowed(.reminders) {
            if readsReminders { grants.append("reminders.read") }
            if changesReminders { grants.append("reminders.write") }
        }
        if allowed(.contacts), contacts { grants.append("contacts.read") }
        if allowed(.location), location { grants.append("location.read") }
        return grants
    }

    /// The permission each operation needs (`OPERATIONS` in the plugin's `device/bridge.py`). Health,
    /// alarms and timers aren't here: this version doesn't answer them.
    static let operationGrants: [String: String] = [
        "calendar.events": "calendar.read", "calendar.create": "calendar.write",
        "reminders.list": "reminders.read", "reminders.create": "reminders.write",
        "reminders.complete": "reminders.write", "reminders.update": "reminders.write",
        "contacts.search": "contacts.read", "location.current": "location.read",
    ]

    /// Every contact detail the plugin knows (`CONTACT_FIELDS`). Contacts is one switch, so a Bot
    /// with it sees them all, and asks for fewer in each search.
    static let contactFields = ["address", "birthday", "email", "phone"]
}

/// What the device registration says this phone shares with one Bot: grants as the plugin's
/// permission names, and the calendars and contact details they cover.
public struct PhoneScope: Equatable, Sendable {
    public var grants: Set<String>
    public var calendars: [PhoneCalendar]
    public var contactFields: [String]

    public init(grants: Set<String>, calendars: [PhoneCalendar], contactFields: [String]) {
        self.grants = grants
        self.calendars = calendars
        self.contactFields = contactFields
    }

    /// `choices` as far as iOS allows, with the chosen calendars that are still on the phone.
    init(_ choices: PhoneChoices, allowed: (PhoneKind) -> Bool, calendars: [PhoneCalendar]) {
        var grants = Set(choices.grants(allowed: allowed))
        let chosen = Set(choices.calendars)
        let shared =
            grants.contains("calendar.read") || grants.contains("calendar.write")
            ? calendars.filter { chosen.contains($0.id) } : []
        // Every chosen calendar deleted: nothing left to share, as the plugin would decide.
        if shared.isEmpty { grants.subtract(["calendar.read", "calendar.write"]) }
        self.grants = grants
        self.calendars = shared
        contactFields = grants.contains("contacts.read") ? PhoneChoices.contactFields : []
    }

    public var calendarIDs: [String] { calendars.map(\.id) }
}
