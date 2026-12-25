import Foundation
import Testing

@testable import HermesKit

/// A demo routine's next run must be the next time its own schedule fires, at any hour of the day.
@MainActor
struct DemoRoutineNextRunTests {
    private let morning = date(year: 2026, month: 12, day: 25, hour: 4, minute: 30)
    private let evening = date(year: 2026, month: 12, day: 22, hour: 21, minute: 15)

    @Test func eachScheduledNextRunMatchesItsScheduleInTheMorning() throws {
        try expectSchedulesMatch(now: morning)
    }

    @Test func eachScheduledNextRunMatchesItsScheduleInTheEvening() throws {
        try expectSchedulesMatch(now: evening)
    }

    private func expectSchedulesMatch(now: Date) throws {
        for agent in ["ops", "atlas"] {
            let routines = DemoRoutines.list(for: agent, now: now).routines
            for routine in routines {
                guard let next = routine.nextRun else { continue }
                if RoutineSchedule.isOneOff(routine.schedule) || routine.isRunningNow { continue }
                try expect(next, matches: routine, now: now)
            }
        }
    }

    private func expect(_ next: Date, matches routine: Routine, now: Date) throws {
        #expect(next > now, "\(routine.name) next run \(next) is not after \(now)")
        let zone = routine.timeZone ?? .current
        var calendar = Calendar(identifier: .gregorian)
        calendar.timeZone = zone
        let parts = calendar.dateComponents([.hour, .minute, .weekday, .day], from: next)

        let fields = routine.schedule.split(separator: " ").map(String.init)
        if fields.count == 5, let minute = Int(fields[0]), let hour = Int(fields[1]) {
            #expect(parts.minute == minute, "\(routine.name) minute \(String(describing: parts.minute))")
            #expect(parts.hour == hour, "\(routine.name) hour \(String(describing: parts.hour))")
            if fields[2] != "*", let day = Int(fields[2]) {
                #expect(parts.day == day, "\(routine.name) day \(String(describing: parts.day))")
            }
            if fields[4] == "1-5" {
                let weekday = parts.weekday ?? 0
                #expect((2...6).contains(weekday), "\(routine.name) weekday \(weekday)")
            } else if fields[4] != "*", let cronDay = Int(fields[4]) {
                // Cron Sunday is 0; Calendar Sunday is 1.
                #expect(
                    parts.weekday == (cronDay % 7) + 1,
                    "\(routine.name) weekday \(String(describing: parts.weekday))")
            }
            return
        }

        if let minutes = intervalMinutes(routine.schedule) {
            if let last = routine.lastRun {
                var fire = last.addingTimeInterval(TimeInterval(minutes * 60))
                while fire <= now { fire = fire.addingTimeInterval(TimeInterval(minutes * 60)) }
                #expect(
                    abs(next.timeIntervalSince(fire)) < 1,
                    "\(routine.name) next \(next) is not the interval after last run \(String(describing: routine.lastRun))"
                )
            } else {
                #expect(next.timeIntervalSince(now) <= TimeInterval(minutes * 60) + 1)
            }
            return
        }

        Issue.record("No check for schedule \(routine.schedule) of \(routine.name)")
    }
}

private func date(year: Int, month: Int, day: Int, hour: Int, minute: Int) -> Date {
    var calendar = Calendar(identifier: .gregorian)
    calendar.timeZone = .current
    return calendar.date(from: DateComponents(year: year, month: month, day: day, hour: hour, minute: minute))!
}

private func intervalMinutes(_ text: String) -> Int? {
    guard let match = text.lowercased().wholeMatch(of: /every (\d+)\s*([mhd])/), let count = Int(match.1) else {
        return nil
    }
    switch match.2 {
    case "m": return count
    case "h": return count * 60
    case "d": return count * 1440
    default: return nil
    }
}
