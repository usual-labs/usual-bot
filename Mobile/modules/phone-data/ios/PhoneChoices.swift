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

/// What the app's code says this phone shares with one Bot (`src/phone/access.ts`): grants by the
/// plugin's permission names, and the calendars and contact details they cover.
public struct PhoneScope: Equatable, Sendable {
    /// Every contact detail the plugin knows (`CONTACT_FIELDS`). Contacts is one switch, so a Bot
    /// with it sees them all, and asks for fewer in each search.
    static let allContactFields = ["address", "birthday", "email", "phone"]

    public var calendars: [PhoneCalendar]
    public var contactFields: [String]

    public init(calendars: [PhoneCalendar], sharesContacts: Bool) {
        self.calendars = calendars
        contactFields = sharesContacts ? Self.allContactFields : []
    }

    public var calendarIDs: [String] { calendars.map(\.id) }
}
