#if os(iOS)
    import EventKit
    import Foundation

    /// A reminder as the Bot reads it, taken from EventKit on the queue where it hands them over.
    struct PhoneReminderRow: Sendable {
        let json: JSONValue
        let title: String
        let notes: String
        /// When it's due, all-day ones at the start of their day; nil when undated.
        let due: Date?
        let completed: Bool
        let completedAt: Date?

        nonisolated init(_ reminder: EKReminder) {
            title = reminder.title ?? ""
            notes = reminder.notes ?? ""
            completed = reminder.isCompleted
            completedAt = reminder.completionDate
            let components = reminder.dueDateComponents
            due = components.flatMap { Calendar.current.date(from: $0) }
            var value: [String: JSONValue] = [
                "id": .string(reminder.calendarItemIdentifier), "title": .string(title),
                "list": .string(reminder.calendar?.title ?? ""),
                "list_id": .string(reminder.calendar?.calendarIdentifier ?? ""),
                "priority": .string(Self.priority(reminder.priority)), "completed": .bool(completed),
            ]
            if !notes.isEmpty { value["notes"] = .string(String(notes.prefix(500))) }
            if let components, components.hour == nil, let day = PhoneTime.day(components) {
                value["due_date"] = .string(day)
                value["all_day"] = true
            } else if let due {
                value["due"] = .string(PhoneTime.string(due))
                value["all_day"] = false
            }
            if let completedAt { value["completed_at"] = .string(PhoneTime.string(completedAt)) }
            json = .object(value)
        }

        /// EventKit's 1 to 9, high to low, as the plugin's four words.
        nonisolated static func priority(_ value: Int) -> String {
            switch value {
            case 1...4: "high"
            case 5: "medium"
            case 6...9: "low"
            default: "none"
            }
        }
    }

    extension NativePhone {
        // MARK: - Reading

        func reminders(_ arguments: [String: JSONValue]) async -> PhoneResult {
            let status = arguments["status"]?.stringValue ?? "incomplete"
            let lists = store.calendars(for: .reminder)
            let wanted = arguments["list_ids"]?.phoneItems?.compactMap(\.stringValue)
            let searched = wanted.map { ids in lists.filter { ids.contains($0.calendarIdentifier) } }
            func instant(_ name: String) -> Date? { arguments[name]?.stringValue.flatMap(PhoneTime.date) }
            let predicate: NSPredicate
            switch status {
            case "completed":
                predicate = store.predicateForCompletedReminders(
                    withCompletionDateStarting: instant("completed_start") ?? .now.addingTimeInterval(-365 * 86400),
                    ending: instant("completed_end"), calendars: searched)
            case "all": predicate = store.predicateForReminders(in: searched)
            default:
                predicate = store.predicateForIncompleteReminders(
                    withDueDateStarting: nil, ending: nil, calendars: searched)
            }
            // Asked for lists none of which is here: nothing, not every list.
            var rows: [PhoneReminderRow] = []
            if searched?.isEmpty != true {
                rows = await withCheckedContinuation { continuation in
                    _ = store.fetchReminders(matching: predicate) { @Sendable found in
                        continuation.resume(returning: (found ?? []).map(PhoneReminderRow.init))
                    }
                }
            }
            let matches = Self.filter(rows, arguments: arguments, status: status)
            let limit = min(max(arguments["limit"]?.intValue ?? 50, 1), 100)
            let offset = max(arguments["offset"]?.intValue ?? 0, 0)
            let page = matches.dropFirst(offset).prefix(limit)
            let next = offset + limit < matches.count ? JSONValue.number(Double(offset + limit)) : .null
            let fallback = store.defaultCalendarForNewReminders()?.calendarIdentifier
            return .succeeded([
                "reminders": .array(page.map(\.json)), "total": .number(Double(matches.count)), "next_offset": next,
                "lists": .array(
                    lists.map { list -> JSONValue in
                        [
                            "id": .string(list.calendarIdentifier), "title": .string(list.title),
                            "writable": .bool(list.allowsContentModifications),
                            "default": .bool(list.calendarIdentifier == fallback),
                        ]
                    }),
            ])
        }

        /// The due range, text and order the Bot asked for (`mobile_reminders_list`'s arguments).
        nonisolated static func filter(
            _ rows: [PhoneReminderRow], arguments: [String: JSONValue], status: String
        ) -> [PhoneReminderRow] {
            let start = arguments["due_start"]?.stringValue.flatMap(PhoneTime.date)
            let end = arguments["due_end"]?.stringValue.flatMap(PhoneTime.date)
            let ranged = start != nil || end != nil
            let undated = arguments["include_undated"]?.boolValue ?? !ranged
            let query = arguments["query"]?.stringValue?.trimmingCharacters(in: .whitespaces) ?? ""
            let kept = rows.filter { row in
                if let due = row.due {
                    if let start, due < start { return false }
                    if let end, due >= end { return false }
                } else if !undated {
                    return false
                }
                guard !query.isEmpty else { return true }
                return row.title.localizedCaseInsensitiveContains(query)
                    || row.notes.localizedCaseInsensitiveContains(query)
            }
            if status == "completed" {
                return kept.sorted { ($0.completedAt ?? .distantPast) > ($1.completedAt ?? .distantPast) }
            }
            // Soonest due first, undated last; with `all`, the done ones after.
            return kept.sorted { a, b in
                if a.completed != b.completed { return !a.completed }
                return (a.due ?? .distantFuture) < (b.due ?? .distantFuture)
            }
        }

        // MARK: - Writing

        func createReminder(_ arguments: [String: JSONValue]) -> PhoneResult {
            guard let title = arguments["title"]?.stringValue?.trimmingCharacters(in: .whitespaces), !title.isEmpty
            else { return .failed("A reminder needs a title.") }
            let reminder = EKReminder(eventStore: store)
            reminder.title = title
            if let notes = arguments["notes"]?.stringValue, !notes.isEmpty { reminder.notes = notes }
            guard let list = reminderList(arguments) ?? store.defaultCalendarForNewReminders() else {
                return .failed("There's no Reminders list by that name or id that you can add to.")
            }
            reminder.calendar = list
            if let problem = applyChanges(arguments, to: reminder) { return .failed(problem) }
            return save(reminder)
        }

        /// Completes a reminder, or changes only the fields given (`mobile_reminder_update`).
        func changeReminder(_ arguments: [String: JSONValue], completing: Bool) -> PhoneResult {
            guard let id = arguments["id"]?.stringValue,
                let reminder = store.calendarItem(withIdentifier: id) as? EKReminder
            else { return .failed("No reminder has that id. List reminders again for its id.") }
            guard reminder.calendar?.allowsContentModifications != false else {
                return .failed("That reminder's list can't be changed.")
            }
            if completing {
                reminder.isCompleted = true
                return save(reminder)
            }
            if let title = arguments["title"]?.stringValue?.trimmingCharacters(in: .whitespaces), !title.isEmpty {
                reminder.title = title
            }
            if let notes = arguments["notes"]?.stringValue { reminder.notes = notes.isEmpty ? nil : notes }
            if arguments["list_id"] != nil || arguments["list"] != nil {
                guard let list = reminderList(arguments) else {
                    return .failed("There's no Reminders list by that name or id that you can add to.")
                }
                reminder.calendar = list
            }
            if let completed = arguments["completed"]?.boolValue { reminder.isCompleted = completed }
            if arguments["clear_due"]?.boolValue == true {
                reminder.dueDateComponents = nil
                for alarm in reminder.alarms ?? [] { reminder.removeAlarm(alarm) }
            }
            if let problem = applyChanges(arguments, to: reminder) { return .failed(problem) }
            return save(reminder)
        }

        /// The list `list_id` or `list` names, if you can add to it.
        private func reminderList(_ arguments: [String: JSONValue]) -> EKCalendar? {
            let lists = store.calendars(for: .reminder).filter(\.allowsContentModifications)
            if let id = arguments["list_id"]?.stringValue { return lists.first { $0.calendarIdentifier == id } }
            if let name = arguments["list"]?.stringValue?.trimmingCharacters(in: .whitespaces) {
                return lists.first { $0.title.compare(name, options: .caseInsensitive) == .orderedSame }
            }
            return nil
        }

        /// Due date and priority. A due time rings, as Reminders does; a due day doesn't.
        private func applyChanges(_ arguments: [String: JSONValue], to reminder: EKReminder) -> String? {
            if let text = arguments["due"]?.stringValue {
                guard let due = PhoneTime.date(text) else {
                    return "due is an ISO 8601 date and time with a time zone."
                }
                reminder.dueDateComponents = Calendar.current.dateComponents(
                    [.year, .month, .day, .hour, .minute, .second, .timeZone], from: due)
                for alarm in reminder.alarms ?? [] { reminder.removeAlarm(alarm) }
                reminder.addAlarm(EKAlarm(absoluteDate: due))
            } else if let text = arguments["due_date"]?.stringValue {
                guard let day = PhoneTime.day(text) else { return "due_date is a date as YYYY-MM-DD." }
                reminder.dueDateComponents = day
                for alarm in reminder.alarms ?? [] { reminder.removeAlarm(alarm) }
            }
            switch arguments["priority"]?.stringValue ?? "" {
            case "high": reminder.priority = 1
            case "medium": reminder.priority = 5
            case "low": reminder.priority = 9
            case "none": reminder.priority = 0
            default: break
            }
            return nil
        }

        private func save(_ reminder: EKReminder) -> PhoneResult {
            do {
                try store.save(reminder, commit: true)
            } catch {
                return .failed("Reminders didn't save it: \(error.localizedDescription)")
            }
            return .succeeded(PhoneReminderRow(reminder).json)
        }
    }
#endif
