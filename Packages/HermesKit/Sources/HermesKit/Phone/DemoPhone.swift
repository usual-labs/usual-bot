#if DEBUG
    import Foundation

    /// A made-up iPhone for the demo and tests: everything allowed, three calendars, and answers
    /// that read like a real week.
    @MainActor
    final class DemoPhone: PhoneDevice {
        var permissions: [PhoneKind: PhonePermission] = [:]
        /// What `ask` turns a question into; allowed unless a test says otherwise.
        var answers: [PhoneKind: PhonePermission] = [:]
        private(set) var asked: [PhoneKind] = []
        private(set) var ran: [PhoneRequest] = []
        var phoneCalendars = DemoPhone.calendars

        static let calendars = [
            PhoneCalendar(id: "demo-cal-home", title: "Home", writable: true),
            PhoneCalendar(id: "demo-cal-work", title: "Work", writable: true),
            PhoneCalendar(id: "demo-cal-holidays", title: "Holidays", writable: false),
        ]

        init(allowed: Bool = true) {
            if allowed { for kind in PhoneKind.allCases { permissions[kind] = .allowed } }
        }

        func permission(_ kind: PhoneKind) -> PhonePermission { permissions[kind] ?? .notAsked }

        func ask(_ kind: PhoneKind) async -> PhonePermission {
            asked.append(kind)
            if permission(kind) == .notAsked { permissions[kind] = answers[kind] ?? .allowed }
            return permission(kind)
        }

        func calendars() -> [PhoneCalendar] { permission(.calendar) == .allowed ? phoneCalendars : [] }

        func run(_ request: PhoneRequest, scope: PhoneScope, inForeground: Bool) async -> PhoneResult {
            ran.append(request)
            switch request.operation {
            case "calendar.events": return .succeeded(["events": .array(Self.week), "truncated": false])
            case "location.current":
                guard inForeground else { return .unavailable(PhoneWords.notInForeground) }
                return .succeeded(["latitude": 48.8566, "longitude": 2.3522, "accuracy_meters": 65])
            default: return .succeeded(["ok": true])
            }
        }

        /// Thursday's events, as the demo's Scout chat reads them.
        static let week: [JSONValue] = [
            [
                "title": "Design review", "calendar": "Work", "start": "2026-12-10T09:00:00+01:00",
                "end": "2026-12-10T10:00:00+01:00", "all_day": false,
            ],
            [
                "title": "Lunch with Sam", "calendar": "Home", "start": "2026-12-10T12:30:00+01:00",
                "end": "2026-12-10T13:30:00+01:00", "all_day": false,
            ],
            [
                "title": "Quarterly planning", "calendar": "Work", "start": "2026-12-10T14:00:00+01:00",
                "end": "2026-12-10T15:30:00+01:00", "all_day": false,
            ],
        ]
    }
#endif
