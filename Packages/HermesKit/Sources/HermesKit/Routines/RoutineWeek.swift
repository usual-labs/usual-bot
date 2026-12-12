import Foundation

/// When routines run over the coming days, for the Routines week view. Worked out here from each
/// schedule, as Hermes would: a cron expression on the routine's clock, an interval from its next
/// run, a one-off at its next run. A schedule this can't read shows only its next run.
public enum RoutineWeek {
    /// One routine on one day.
    public struct Entry: Identifiable, Equatable, Sendable {
        public let routineID: Routine.ID
        /// Its first run that day.
        public let first: Date
        /// How many times it runs that day: more than a few show as a count, not as times.
        public let count: Int

        public var id: String { "\(routineID) \(first.timeIntervalSince1970)" }
    }

    /// One day of the week view, its entries in time order.
    public struct Day: Identifiable, Equatable, Sendable {
        public let start: Date
        public var entries: [Entry]

        public var id: Date { start }
    }

    /// The runs of `routines` over `days` days from the start of `now`'s day on `calendar`, which
    /// is the device's. Paused and finished routines don't run.
    public static func days(
        _ routines: [Routine], from now: Date = .now, days: Int = 7, calendar: Calendar = .current
    ) -> [Day] {
        let start = calendar.startOfDay(for: now)
        guard let end = calendar.date(byAdding: .day, value: days, to: start) else { return [] }
        var byDay: [Date: [Entry]] = [:]
        for routine in routines where routine.isOn && !routine.isFinished {
            let runs = times(of: routine, from: now, to: end)
            for (day, dayRuns) in Dictionary(grouping: runs, by: { calendar.startOfDay(for: $0) }) {
                guard let first = dayRuns.min() else { continue }
                byDay[day, default: []].append(Entry(routineID: routine.id, first: first, count: dayRuns.count))
            }
        }
        return (0..<days).compactMap { offset in
            guard let day = calendar.date(byAdding: .day, value: offset, to: start) else { return nil }
            let entries = (byDay[day] ?? []).sorted { ($0.first, $0.routineID) < ($1.first, $1.routineID) }
            return Day(start: day, entries: entries)
        }
    }

    /// Run times of `routine` from `now` until `end`, at most `limit`.
    static func times(of routine: Routine, from now: Date, to end: Date, limit: Int = 2000) -> [Date] {
        let text = routine.schedule.trimmingCharacters(in: .whitespaces).lowercased()
        if let minutes = intervalMinutes(text), minutes > 0, let next = routine.nextRun {
            var runs: [Date] = []
            var at = next
            while at < end, runs.count < limit {
                if at >= now { runs.append(at) }
                at = at.addingTimeInterval(TimeInterval(minutes * 60))
            }
            return runs
        }
        if !routine.isOneOff, let cron = CronFields(routine.schedule) {
            var calendar = Calendar(identifier: .gregorian)
            calendar.timeZone = routine.timeZone ?? .current
            return cron.times(from: now, to: end, calendar: calendar, limit: limit)
        }
        guard let next = routine.nextRun, next >= now, next < end else { return [] }
        return [next]
    }

    /// "every 30m", "every 2h", "every 1d", as the gateway shows an interval or as one was typed.
    private static func intervalMinutes(_ text: String) -> Int? {
        guard let match = text.wholeMatch(of: /every (\d+)\s*([mhd])/), let count = Int(match.1) else { return nil }
        switch match.2 {
        case "h": return count * 60
        case "d": return count * 1440
        default: return count
        }
    }
}

/// A five-field cron expression as sets of the minutes, hours, days, months and weekdays it allows.
struct CronFields {
    let minutes: Set<Int>
    let hours: Set<Int>
    let days: Set<Int>
    let months: Set<Int>
    /// 0 is Sunday; 7 is read as 0.
    let weekdays: Set<Int>
    /// Cron runs on a day that matches either field when both are restricted.
    let daysRestricted: Bool
    let weekdaysRestricted: Bool

    init?(_ text: String) {
        let fields = text.split(separator: " ").map { String($0).lowercased() }
        guard fields.count == 5,
            let minutes = Self.values(fields[0], in: 0...59),
            let hours = Self.values(fields[1], in: 0...23),
            let days = Self.values(fields[2], in: 1...31),
            let months = Self.values(fields[3], in: 1...12, names: Self.monthNames),
            let weekdays = Self.values(fields[4], in: 0...7, names: Self.dayNames)
        else { return nil }
        self.minutes = minutes
        self.hours = hours
        self.days = days
        self.months = months
        self.weekdays = Set(weekdays.map { $0 % 7 })
        daysRestricted = fields[2] != "*"
        weekdaysRestricted = fields[4] != "*"
    }

    private static let dayNames = ["sun", "mon", "tue", "wed", "thu", "fri", "sat"]
    private static let monthNames = [
        "", "jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec",
    ]

    /// `*`, `5`, `1-5`, `*/15`, `1-30/2`, `mon-fri` and lists of them.
    private static func values(_ field: String, in range: ClosedRange<Int>, names: [String] = []) -> Set<Int>? {
        var result: Set<Int> = []
        for part in field.split(separator: ",") {
            let pieces = part.split(separator: "/", maxSplits: 1)
            let step = pieces.count == 2 ? Int(pieces[1]) : 1
            guard let step, step > 0 else { return nil }
            let span: ClosedRange<Int>
            if pieces[0] == "*" {
                span = range
            } else {
                let bounds = pieces[0].split(separator: "-", maxSplits: 1).map { number(String($0), names: names) }
                guard let low = bounds.first ?? nil else { return nil }
                let high = bounds.count == 2 ? bounds[1] : (pieces.count == 2 ? range.upperBound : low)
                guard let high, low <= high, range.contains(low), range.contains(high) else { return nil }
                span = low...high
            }
            result.formUnion(stride(from: span.lowerBound, through: span.upperBound, by: step))
        }
        return result.isEmpty ? nil : result
    }

    private static func number(_ text: String, names: [String]) -> Int? {
        Int(text) ?? names.firstIndex(of: text)
    }

    func matches(day: Int, month: Int, weekday: Int) -> Bool {
        guard months.contains(month) else { return false }
        switch (daysRestricted, weekdaysRestricted) {
        case (true, true): return days.contains(day) || weekdays.contains(weekday)
        case (true, false): return days.contains(day)
        case (false, true): return weekdays.contains(weekday)
        case (false, false): return true
        }
    }

    /// Its times from `now` until `end`, on `calendar`'s clock.
    func times(from now: Date, to end: Date, calendar: Calendar, limit: Int) -> [Date] {
        var runs: [Date] = []
        var day = calendar.startOfDay(for: now)
        let sortedHours = hours.sorted()
        let sortedMinutes = minutes.sorted()
        while day < end, runs.count < limit {
            let parts = calendar.dateComponents([.day, .month, .weekday], from: day)
            if let date = parts.day, let month = parts.month, let weekday = parts.weekday,
                matches(day: date, month: month, weekday: weekday - 1)
            {
                for hour in sortedHours {
                    for minute in sortedMinutes {
                        // A time DST skips has no date; the scheduler skips it too.
                        guard
                            let at = calendar.date(bySettingHour: hour, minute: minute, second: 0, of: day),
                            calendar.component(.hour, from: at) == hour
                        else { continue }
                        if at >= now, at < end { runs.append(at) }
                        if runs.count >= limit { return runs }
                    }
                }
            }
            guard let next = calendar.date(byAdding: .day, value: 1, to: day) else { break }
            day = next
        }
        return runs
    }
}
