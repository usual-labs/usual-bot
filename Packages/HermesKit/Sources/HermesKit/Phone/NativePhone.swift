#if os(iOS)
    import Contacts
    import EventKit
    import Foundation

    /// The iPhone's own Calendar, Reminders, Contacts and location, answering Hermes Mobile's
    /// requests. Calendar, Reminders and Contacts work in the background once allowed; location only
    /// while the app is open (When In Use).
    @MainActor
    public final class NativePhone: PhoneDevice {
        let store = EKEventStore()
        let contacts = CNContactStore()
        let location = PhoneLocation()

        public init() {}

        public func permission(_ kind: PhoneKind) -> PhonePermission {
            switch kind {
            case .calendar: Self.permission(EKEventStore.authorizationStatus(for: .event))
            case .reminders: Self.permission(EKEventStore.authorizationStatus(for: .reminder))
            case .contacts:
                switch CNContactStore.authorizationStatus(for: .contacts) {
                // Limited access counts: the Bot searches the contacts you picked.
                case .authorized, .limited: .allowed
                case .notDetermined: .notAsked
                default: .denied
                }
            case .location: location.permission
            }
        }

        private static func permission(_ status: EKAuthorizationStatus) -> PhonePermission {
            switch status {
            case .fullAccess: .allowed
            // Adding an event from a chat may have asked for adding only; reading asks again.
            case .notDetermined, .writeOnly: .notAsked
            default: .denied
            }
        }

        public func ask(_ kind: PhoneKind) async -> PhonePermission {
            switch kind {
            case .calendar: _ = try? await store.requestFullAccessToEvents()
            case .reminders: _ = try? await store.requestFullAccessToReminders()
            case .contacts: _ = try? await contacts.requestAccess(for: .contacts)
            case .location: await location.ask()
            }
            return permission(kind)
        }

        public func calendars() -> [PhoneCalendar] {
            guard permission(.calendar) == .allowed else { return [] }
            return store.calendars(for: .event)
                .map {
                    PhoneCalendar(id: $0.calendarIdentifier, title: $0.title, writable: $0.allowsContentModifications)
                }
                .sorted { $0.title.localizedStandardCompare($1.title) == .orderedAscending }
        }

        public func run(_ request: PhoneRequest, scope: PhoneScope, inForeground: Bool) async -> PhoneResult {
            let arguments = request.arguments
            switch request.operation {
            case "calendar.events": return events(arguments, scope: scope)
            case "calendar.create": return createEvent(arguments, scope: scope)
            case "reminders.list": return await reminders(arguments)
            case "reminders.create": return createReminder(arguments)
            case "reminders.complete": return changeReminder(arguments, completing: true)
            case "reminders.update": return changeReminder(arguments, completing: false)
            case "contacts.search": return await searchContacts(arguments, scope: scope)
            case "location.current":
                guard inForeground else { return .unavailable(PhoneWords.notInForeground) }
                return await location.current()
            default: return .unavailable(PhoneWords.notSupported)
            }
        }

        // MARK: - Calendar

        /// At most 31 days and 50 events, from the shared calendars or the ones asked for.
        private func events(_ arguments: [String: JSONValue], scope: PhoneScope) -> PhoneResult {
            guard let start = arguments["start"]?.stringValue.flatMap(PhoneTime.date),
                let end = arguments["end"]?.stringValue.flatMap(PhoneTime.date), end > start
            else { return .failed("start and end are ISO 8601 dates and times with a time zone, end after start.") }
            guard end.timeIntervalSince(start) <= 31 * 86400 else { return .failed("Ask for 31 days or fewer.") }
            let asked = arguments["calendar_ids"]?.phoneItems?.compactMap(\.stringValue) ?? []
            let ids = asked.isEmpty ? scope.calendarIDs : asked.filter(scope.calendarIDs.contains)
            let calendars = store.calendars(for: .event).filter { ids.contains($0.calendarIdentifier) }
            guard !calendars.isEmpty else { return .unavailable(PhoneWords.notShared) }
            let predicate = store.predicateForEvents(withStart: start, end: end, calendars: calendars)
            let found = store.events(matching: predicate).sorted { $0.startDate < $1.startDate }
            return .succeeded([
                "events": .array(found.prefix(50).map(Self.event)), "truncated": .bool(found.count > 50),
                "time_zone": .string(TimeZone.current.identifier),
            ])
        }

        private func createEvent(_ arguments: [String: JSONValue], scope: PhoneScope) -> PhoneResult {
            guard let title = arguments["title"]?.stringValue?.trimmingCharacters(in: .whitespaces), !title.isEmpty
            else { return .failed("An event needs a title.") }
            guard let start = arguments["start"]?.stringValue.flatMap(PhoneTime.date),
                let end = arguments["end"]?.stringValue.flatMap(PhoneTime.date), end >= start
            else { return .failed("start and end are ISO 8601 dates and times with a time zone, end after start.") }
            let writable = store.calendars(for: .event).filter {
                $0.allowsContentModifications && scope.calendarIDs.contains($0.calendarIdentifier)
            }
            let calendar: EKCalendar?
            if let id = arguments["calendar_id"]?.stringValue {
                calendar = writable.first { $0.calendarIdentifier == id }
            } else if let preferred = store.defaultCalendarForNewEvents,
                writable.contains(where: { $0.calendarIdentifier == preferred.calendarIdentifier })
            {
                calendar = preferred
            } else {
                calendar = writable.count == 1 ? writable.first : nil
            }
            guard let calendar else {
                return .failed(
                    "Choose one of the shared calendars you can add to: pass its calendar_id from mobile_devices.")
            }
            let event = EKEvent(eventStore: store)
            event.calendar = calendar
            event.title = title
            event.startDate = start
            event.endDate = end
            if let notes = arguments["notes"]?.stringValue, !notes.isEmpty { event.notes = notes }
            do {
                try store.save(event, span: .thisEvent, commit: true)
            } catch {
                return .failed("Calendar didn't save the event: \(error.localizedDescription)")
            }
            return .succeeded(Self.event(event))
        }

        static func event(_ event: EKEvent) -> JSONValue {
            var value: [String: JSONValue] = [
                "id": .string(event.eventIdentifier ?? ""), "title": .string(event.title ?? ""),
                "calendar_id": .string(event.calendar?.calendarIdentifier ?? ""),
                "calendar": .string(event.calendar?.title ?? ""), "start": .string(PhoneTime.string(event.startDate)),
                "end": .string(PhoneTime.string(event.endDate)), "all_day": .bool(event.isAllDay),
            ]
            if let place = event.location, !place.isEmpty { value["location"] = .string(place) }
            if let notes = event.notes, !notes.isEmpty { value["notes"] = .string(String(notes.prefix(500))) }
            if let url = event.url { value["url"] = .string(url.absoluteString) }
            return .object(value)
        }
    }
#endif
