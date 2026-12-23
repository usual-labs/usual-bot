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
