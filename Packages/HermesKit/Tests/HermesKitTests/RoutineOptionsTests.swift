import Foundation
import Testing

@testable import HermesKit

/// A job with the fields Hermes 0.22.6 and later keep: `repeat`, `context_from`, `catch_up` and
/// the run the ledger holds.
private func job(
    repeatValue: JSONValue = ["times": .null, "completed": 0], context: JSONValue = .null,
    catchUp: JSONValue = .null, live: JSONValue = .null, lastStatus: String = "ok"
) -> JSONValue {
    [
        "id": "a1b2c3", "name": "Deploy watch", "prompt": "Look at the deploy queue",
        "schedule": ["kind": "interval", "minutes": 30, "display": "every 30m"],
        "schedule_display": "every 30m", "enabled": true, "state": "scheduled",
        "next_run_at": "2026-12-08T10:30:00+00:00", "last_run_at": "2026-12-08T10:00:00+00:00",
        "last_status": .string(lastStatus), "deliver": "local", "repeat": repeatValue,
        "context_from": context, "catch_up": catchUp, "live_execution": live,
    ]
}

struct RoutineOptionTests {
    @Test func readsTheOptions() throws {
        let plain = try #require(Routine(job: job()))
        #expect(plain.repeatTimes == nil)
        #expect(!plain.continuity)
        #expect(plain.catchUp == nil)
        #expect(!plain.isRunningNow)

        let set = try #require(
            Routine(
                job: job(
                    repeatValue: ["times": 5, "completed": 2], context: ["self", "upstream1"], catchUp: false,
                    live: ["id": "exec-1"], lastStatus: "cancelled")))
        #expect(set.repeatTimes == 5)
        #expect(set.repeatCompleted == 2)
        #expect(set.continuity)
        #expect(set.contextFrom == ["upstream1"])
        #expect(set.catchUp == false)
        #expect(set.isRunningNow)
        #expect(set.lastRunCancelled)
        #expect(!set.lastRunFailed)
    }

    @Test func sendsOptionsOnlyWhereTheGatewayTakesThem() {
        let draft = RoutineDraft(
            prompt: "Look", schedule: "every 30m", delivery: .pastRunsOnly, repeatTimes: 3, continuity: true,
            catchUp: true)
        let utc = TimeZone(identifier: "UTC")!
        let old = draft.createBody(profile: "ops", timeZone: utc, features: .none)
        #expect(old["repeat"] == nil && old["context_from"] == nil && old["catch_up"] == nil)
        let new = draft.createBody(profile: "ops", timeZone: utc, features: .all)
        #expect(new["repeat"] == 3)
        #expect(new["context_from"] == ["self"])
        #expect(new["catch_up"] == true)
        // A one-off runs once whatever the count says.
        var once = draft
        once.schedule = "in 2h"
        #expect(once.createBody(profile: "ops", timeZone: utc, features: .all)["repeat"] == nil)
    }

    @Test func editsSendOnlyTheOptionsThatChanged() throws {
        let routine = try #require(
            Routine(job: job(repeatValue: ["times": 5, "completed": 2], context: ["upstream1"])))
        var draft = RoutineDraft(routine, profile: "ops")
        #expect(draft.updates(from: routine, profile: "ops") == [:])
        draft.repeatTimes = nil
        draft.continuity = true
        draft.catchUp = false
        let updates = draft.updates(from: routine, profile: "ops")
        #expect(updates["repeat"] == ["times": .null, "completed": 2])
        #expect(updates["context_from"] == ["upstream1", "self"])
        #expect(updates["catch_up"] == false)
    }

    @Test func featuresFollowTheVersion() {
        #expect(RoutineFeatures(version: nil) == .none)
        #expect(RoutineFeatures(version: "0.22.5") == .none)
        let first = RoutineFeatures(version: "0.22.6")
        #expect(first.stop && first.stopAfter && first.missedRuns && !first.continuity)
        #expect(RoutineFeatures(version: "v0.23.6.dev0") == .all)
        #expect(RoutineFeatures(version: "1.0") == .all)
        #expect(RoutineFeatures.parts("0.23.6+abc") == [0, 23, 6])
    }

    @Test func intervalAndOnceRoundTrip() {
        let interval = RoutineSchedule.Choice("every 120m")
        #expect(interval.preset == .interval && interval.amount == 2 && interval.unit == .hours)
        #expect(interval.expression == "every 2h")
        // Saved untouched, it isn't sent again: that would move its next run.
        #expect(RoutineSchedule.same("every 2h", "every 120m"))
        #expect(RoutineSchedule.same("in 3h", "in 180m"))
        #expect(!RoutineSchedule.same("every 2h", "every 3h"))
        #expect(!RoutineSchedule.same("every monday 9am", "every monday 10am"))
        #expect(!RoutineSchedule.same("0 9 * 1 *", "0 9 * * *"))
        let once = RoutineSchedule.Choice("in 30m")
        #expect(once.preset == .once && once.amount == 30 && once.unit == .minutes)
        #expect(RoutineSchedule.isOneOff("in 30m"))
        #expect(!RoutineSchedule.isOneOff("every 30m"))
        let posix = Locale(identifier: "en_US_POSIX")
        #expect(RoutineSchedule.plainWords("in 3h", locale: posix) == "Once, in 3 hours")
        #expect(RoutineSchedule.plainWords("once in 3h", locale: posix) == "Once, in 3 hours")
        #expect(RoutineSchedule.plainWords("once in 20m", locale: posix) == "Once, in 20 minutes")
        #expect(RoutineSchedule.plainWords("once in 2d", locale: posix) == "Once, in 2 days")
        #expect(RoutineSchedule.plainWords("ONCE IN 3H", locale: posix) == "Once, in 3 hours")
        #expect(RoutineSchedule.plainWords("Once in 20m", locale: posix) == "Once, in 20 minutes")
    }
}

struct RoutineRunRowTests {
    @Test func aStoppedRunSaysWhyAndHowLong() throws {
        let row: JSONValue = [
            "id": "sess-1", "started_at": 1_000, "ended_at": 1_134, "message_count": 4,
            "title": "CANCELLED · cancelled on request (Stop)",
        ]
        let run = try #require(RoutineRun(row: row))
        #expect(run.status == .cancelled)
        #expect(run.reason == "cancelled on request (Stop)")
        #expect(run.duration == 134)
    }

    @Test func aMissedScriptRunIsMissed() throws {
        let row: JSONValue = [
            "id": "cron_output:a1:exec:0", "started_at": 1_000, "ended_at": 1_000, "source": "cron_output",
            "title": "MISSED · missed ×3 (skipped, catch-up off)",
        ]
        let run = try #require(RoutineRun(row: row))
        #expect(run.status == .missed)
        #expect(run.reason == "missed ×3 (skipped, catch-up off)")
        #expect(run.duration == nil)
    }
}

struct RoutineWeekTests {
    private var utc: Calendar {
        var calendar = Calendar(identifier: .gregorian)
        calendar.timeZone = TimeZone(identifier: "UTC")!
        return calendar
    }

    /// Tuesday 8 December 2026, 07:00 UTC.
    private let now = Date(timeIntervalSince1970: 1_796_713_200)

    @Test func weekdaysRunFiveTimesAWeek() {
        let routine = Routine(
            id: "w", name: "Brief", schedule: "0 9 * * 1-5", isOn: true, timeZone: TimeZone(identifier: "UTC"))
        let days = RoutineWeek.days([routine], from: now, calendar: utc)
        #expect(days.count == 7)
        #expect(days.filter { !$0.entries.isEmpty }.count == 5)
        #expect(days[0].entries.first?.count == 1)
    }

    @Test func anIntervalCountsItsRunsADay() {
        let routine = Routine(
            id: "i", name: "Watch", schedule: "every 30m", isOn: true, nextRun: now.addingTimeInterval(600))
        let days = RoutineWeek.days([routine], from: now, calendar: utc)
        // 07:10 to midnight is 34 runs; every other day 48.
        #expect(days[0].entries.first?.count == 34)
        #expect(days[1].entries.first?.count == 48)
    }

    @Test func pausedAndOneOffRoutines() {
        let paused = Routine(id: "p", name: "P", schedule: "0 9 * * *", isOn: false)
        let once = Routine(
            id: "o", name: "O", schedule: "once in 3h", isOn: true, nextRun: now.addingTimeInterval(3 * 3600),
            scheduleText: "in 3h", scheduleKind: "once")
        let days = RoutineWeek.days([paused, once], from: now, calendar: utc)
        #expect(days.flatMap(\.entries).map(\.routineID) == ["o"])
    }

    @Test func readsCronFields() throws {
        let fields = try #require(CronFields("*/15 9-17 * * mon-fri"))
        #expect(fields.minutes == [0, 15, 30, 45])
        #expect(fields.hours == Set(9...17))
        #expect(fields.weekdays == Set(1...5))
        #expect(CronFields("0 9 * *") == nil)
        #expect(CronFields("61 9 * * *") == nil)
    }
}
