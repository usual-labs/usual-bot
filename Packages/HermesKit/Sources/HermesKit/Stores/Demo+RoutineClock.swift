#if DEBUG
    import Foundation

    extension DemoRoutines {
        /// The next time `schedule` fires after `now`, for the shapes the demo uses: a daily,
        /// weekday, weekly or monthly cron, or "every N minutes". A one-off has no next fire here.
        static func nextRun(
            of schedule: String, after now: Date, lastRun: Date? = nil, timeZone: TimeZone? = nil
        ) -> Date? {
            if RoutineSchedule.isOneOff(schedule) { return nil }
            if let minutes = intervalMinutes(schedule), minutes > 0 {
                let step = TimeInterval(minutes * 60)
                if let lastRun {
                    var fire = lastRun.addingTimeInterval(step)
                    while fire <= now { fire = fire.addingTimeInterval(step) }
                    return fire
                }
                return now.addingTimeInterval(step)
            }
            let fields = schedule.split(separator: " ").map(String.init)
            guard fields.count == 5, let minute = Int(fields[0]), let hour = Int(fields[1]),
                (0..<60).contains(minute), (0..<24).contains(hour)
            else { return nil }

            var calendar = Calendar(identifier: .gregorian)
            calendar.timeZone = timeZone ?? .current
            var probe = now
            for _ in 0..<400 {
                guard
                    let candidate = calendar.nextDate(
                        after: probe, matching: DateComponents(hour: hour, minute: minute, second: 0),
                        matchingPolicy: .nextTime)
                else { return nil }
                if matches(candidate, day: fields[2], weekday: fields[4], calendar: calendar) {
                    return candidate
                }
                probe = candidate
            }
            return nil
        }

        private static func matches(_ date: Date, day: String, weekday: String, calendar: Calendar) -> Bool {
            if day != "*" {
                guard let wanted = Int(day) else { return false }
                return calendar.component(.day, from: date) == wanted
            }
            if weekday == "*" { return true }
            // Calendar: Sunday is 1. Cron: Sunday is 0.
            let cron = calendar.component(.weekday, from: date) - 1
            if weekday == "1-5" { return (1...5).contains(cron) }
            guard let wanted = Int(weekday) else { return false }
            return cron == wanted % 7
        }

        private static func intervalMinutes(_ text: String) -> Int? {
            guard let match = text.lowercased().wholeMatch(of: /every (\d+)\s*([mhd])/), let count = Int(match.1)
            else { return nil }
            switch match.2 {
            case "m": return count
            case "h": return count * 60
            case "d": return count * 1440
            default: return nil
            }
        }
    }
#endif
