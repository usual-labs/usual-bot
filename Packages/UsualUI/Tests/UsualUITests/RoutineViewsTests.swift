import Foundation
import HermesKit
import Testing

@testable import UsualUI

#if os(macOS)
    import AppKit
#endif

struct RoutineViewsTests {
    private let now = Date(timeIntervalSince1970: 1_796_602_032)  // 2026-12-07 00:07 UTC

    @Test func aRunThatDidntStartSaysSoInTheList() {
        let blocked = Routine(
            id: "1", name: "Morning briefing", schedule: "0 8 * * *", isOn: true,
            lastError: "attached skill 'google-workspace' is not ready", lastRunBlocked: true)
        #expect(
            RoutineStatus.status(for: blocked, now: now)
                == "Last run didn't start: attached skill 'google-workspace' is not ready")
        // The detail shows it on its own line.
        #expect(RoutineStatus.status(for: blocked, failure: false, now: now) == "")
        #expect(RoutineDescriptions.status(.didNotRun) == "Didn't run")
    }

    /// The row under the picker says "In 30 minutes", so the option itself needs no "in".
    @Test func theOnceOptionIsOneWord() {
        #expect(RoutineEditor.title(.once) == "Once")
    }

    @Test func aScheduleOnAnotherClockSaysWhich() {
        let berlin = TimeZone(identifier: "Europe/Berlin")!
        let utc = Routine(
            id: "1", name: "Morning briefing", schedule: "0 8 * * *", isOn: true,
            nextRun: now.addingTimeInterval(8 * 3600), timeZone: TimeZone(secondsFromGMT: 0))
        #expect(RoutineStatus.schedule(of: utc, device: berlin).hasSuffix(" UTC"))
        let here = Routine(
            id: "2", name: "Morning briefing", schedule: "0 8 * * *", isOn: true,
            nextRun: now.addingTimeInterval(8 * 3600), timeZone: berlin)
        #expect(!RoutineStatus.schedule(of: here, device: berlin).hasSuffix("UTC"))
    }

    @Test func aOneOffMadeAnHourAgoReadsOnceAndTheLiveTime() {
        // Made for 3 hours, one hour ago, so two hours remain. The page rounds 2 h to "in 2 hours".
        // 2 h 40 min left rounds to "in 3 hours" on both the page and the row.
        let routine = Routine(
            id: "invoice", name: "Remind me to send the invoice", schedule: "once in 3h", isOn: true,
            nextRun: now.addingTimeInterval(2 * 3600), scheduleKind: "once")
        #expect(
            RoutineStatus.scheduleLine(for: routine, isRunning: false, now: now)
                == "Once\(RoutineStatus.separator)in 2\u{00A0}hours")
        #expect(RoutineDescriptions.relativeWords(now.addingTimeInterval(2 * 3600 + 40 * 60), now: now) == "in 3 hours")
    }

    @Test func aOneOffWithNoNextTimeReadsOnce() {
        let routine = Routine(
            id: "invoice", name: "Remind me", schedule: "once in 3h", isOn: true, scheduleKind: "once")
        #expect(RoutineStatus.scheduleLine(for: routine, isRunning: false, now: now) == "Once")
    }

    @Test func aRecurringNextTimeFiveMinutesPastPrintsNoTime() {
        let routine = Routine(
            id: "health", name: "Morning health check", schedule: "0 8 * * *", isOn: true,
            nextRun: now.addingTimeInterval(-5 * 60))
        let words = RoutineStatus.scheduleLine(for: routine, isRunning: false, now: now)
        #expect(!words.contains("ago"))
        #expect(!words.contains("next"))
        #expect(words == RoutineStatus.keepingNumberWithUnit(RoutineStatus.schedule(of: routine)))
    }

    @Test func aFailedRunWithAPastNextTimePrintsLastRunFailedAndNoAgo() {
        let routine = Routine(
            id: "backups", name: "Verify last night's backups", schedule: "0 6 * * *", isOn: true,
            nextRun: now.addingTimeInterval(-5 * 60), lastRunFailed: true, lastError: "Provider timed out")
        let words = RoutineStatus.scheduleLine(for: routine, isRunning: false, now: now)
        #expect(words.contains("Last run failed"))
        #expect(!words.contains("ago"))
        #expect(RoutineStatus.errorLine(for: routine) == "Provider timed out")
    }

    @Test func aNumberStaysWithItsUnitOnTheScheduleLine() {
        let routine = Routine(
            id: "backups", name: "Verify last night's backups", schedule: "0 6 * * *", isOn: true,
            nextRun: now.addingTimeInterval(7 * 3600), lastRunFailed: true, lastError: "Provider timed out")
        let words = RoutineStatus.scheduleLine(for: routine, isRunning: false, now: now)
        #expect(words.contains("7\u{00A0}hours"), "\(words)")
        #expect(words.contains("6:00\u{00A0}AM"), "\(words)")
        #expect(!words.contains("\u{0020}·"), "\(words)")
    }

    @Test func theRowAndThePageSayTheSameRelativeTime() {
        // 2 h 40 min left: named, wide, rounds to the nearest hour, so both say "in 3 hours".
        let left = now.addingTimeInterval(2 * 3600 + 40 * 60)
        #expect(RoutineDescriptions.relativeWords(left, now: now) == "in 3 hours")
        let offsets: [TimeInterval] = [
            60, 5 * 60, 30 * 60, 59 * 60, 90 * 60, 2 * 3600, 2 * 3600 + 40 * 60, 3 * 3600, 6 * 3600,
            6.5 * 3600, 7 * 3600, 12 * 3600, 18 * 3600, 23 * 3600, 24 * 3600, 25 * 3600, 36 * 3600,
            2 * 86400, 2.5 * 86400, 3 * 86400,
        ]
        #expect(offsets.count == 20)
        for offset in offsets {
            let next = now.addingTimeInterval(offset)
            let routine = Routine(
                id: "r", name: "R", schedule: "0 8 * * *", isOn: true, nextRun: next)
            let shared = RoutineDescriptions.relativeWords(next, now: now)
            let page = RoutineDescriptions.nextRun(routine, now: now) ?? ""
            let row = RoutineStatus.scheduleLine(for: routine, isRunning: false, now: now)
            // The row glues a number to its unit; the page's string is unchanged.
            let rowWords = row.replacingOccurrences(of: "\u{00A0}", with: " ")
            #expect(page.contains(shared), "offset \(offset): page \(page) shared \(shared)")
            #expect(rowWords.contains(shared), "offset \(offset): row \(row) shared \(shared)")
            #expect(rowWords.contains("next \(shared)"), "offset \(offset): row \(row)")
        }
    }

    /// Hermes's built-in templates (`cron/blueprint_catalog.py`).
    private static let hermesTemplates = [
        "morning-brief", "important-mail", "weekly-review", "workday-start", "custom-reminder", "evening-winddown",
        "news-digest", "bill-renewal-watch", "price-watch", "competitor-watch", "habit-checkin", "hydration-move",
        "meal-plan", "learn-daily", "gratitude-journal", "on-this-day",
    ]

    @Test func eachTemplateHasItsOwnIcon() {
        let icons = Self.hermesTemplates.map { key in
            NewRoutineSheet.icon(
                for: RoutineTemplate(
                    key: key, title: key, summary: "", category: "daily", fields: [], scheduleTemplate: "0 8 * * *"))
        }
        #expect(Set(icons).count == icons.count)
        // One a plugin brings falls back to its category's.
        let plugin = RoutineTemplate(
            key: "plugin-thing", title: "Plugin", summary: "", category: "email", fields: [],
            scheduleTemplate: "0 8 * * *")
        #expect(NewRoutineSheet.icon(for: plugin) == "envelope")
        #if os(macOS)
            for icon in icons + [NewRoutineSheet.icon(for: plugin)] {
                #expect(NSImage(systemSymbolName: icon, accessibilityDescription: nil) != nil, "\(icon)")
            }
        #endif
    }
}
