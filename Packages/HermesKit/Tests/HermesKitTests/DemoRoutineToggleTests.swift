import Foundation
import Testing

@testable import HermesKit

@MainActor
struct DemoRoutineToggleTests {
    @Test func turningADemoRoutineOffAndOnKeepsItsNextRun() async throws {
        let now = date(year: 2026, month: 12, day: 25, hour: 4, minute: 30)
        let list = DemoRoutines.list(for: "ops", now: now)
        let backups = try #require(list.routines.first { $0.id == "backups" })
        let before = try #require(backups.nextRun)

        list.setOn(false, for: backups)
        try await waitUntilOnMain {
            let routine = list.routines.first { $0.id == "backups" }
            return routine?.isOn == false && routine?.nextRun == nil
        }
        let paused = try #require(list.routines.first { $0.id == "backups" })
        list.setOn(true, for: paused)
        try await waitUntilOnMain {
            let routine = list.routines.first { $0.id == "backups" }
            return routine?.isOn == true && routine?.nextRun != nil
        }

        let after = try #require(list.routines.first { $0.id == "backups" }?.nextRun)
        #expect(after == before, "next run moved from \(before) to \(after)")
    }
}

private func date(year: Int, month: Int, day: Int, hour: Int, minute: Int) -> Date {
    var calendar = Calendar(identifier: .gregorian)
    calendar.timeZone = .current
    return calendar.date(from: DateComponents(year: year, month: month, day: day, hour: hour, minute: minute))!
}
