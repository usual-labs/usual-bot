import Foundation
import Testing

@testable import HermesKit

/// A job after a run, as `cron/jobs.py`'s `_record_run_outcome` leaves it.
private func job(lastStatus: String? = "ok", lastError: String? = nil) -> JSONValue {
    [
        "id": "brief", "name": "Morning briefing", "prompt": "Produce a concise morning briefing",
        "schedule": ["kind": "cron", "expr": "0 8 * * *", "display": "0 8 * * *"],
        "schedule_display": "0 8 * * *", "enabled": true, "state": "scheduled",
        "next_run_at": "2026-12-08T08:00:00+00:00", "last_run_at": "2026-12-07T00:07:12.512345+00:00",
        "last_status": lastStatus.map(JSONValue.string) ?? .null,
        "last_error": lastError.map(JSONValue.string) ?? .null, "deliver": "bot-chat:scout",
        "skills": ["google-workspace"],
    ]
}

private func text(_ value: JSONValue) -> String {
    String(decoding: try! JSONEncoder().encode(value), as: UTF8.self)
}

/// What Hermes's pre-run check stores when an attached skill isn't set up (`scheduler_preflight.py`).
private let notReady =
    "attached skill 'google-workspace' is not ready: missing env $GOOGLE_CLIENT_SECRET. Provide the missing prerequisites or detach the skill from this job."

/// The run's session, started a minute before the job was marked.
private let lastRun = 1_796_602_032.0

struct RoutineOutcomeParsingTests {
    @Test func aRunThatNeverStartedIsntAFinishedOne() throws {
        let blocked = try #require(
            Routine(job: job(lastStatus: "blocked_config", lastError: "[blocked_config] \(notReady)")))
        #expect(blocked.lastRunBlocked)
        #expect(!blocked.lastRunFailed)
        #expect(blocked.lastError == notReady)

        // Hermes alerts once; later blocks carry the silent marker.
        let again = try #require(
            Routine(job: job(lastStatus: "blocked_config", lastError: "[blocked_config:silent] \(notReady)")))
        #expect(again.lastRunBlocked)
        #expect(again.lastError == notReady)

        let fine = try #require(Routine(job: job()))
        #expect(!fine.lastRunBlocked)
        #expect(fine.lastError == nil)
    }

    @Test func aRunsSessionIsLiveOnlyWhileTheSchedulerOwnsIt() throws {
        func row(_ fields: [String: JSONValue]) -> JSONValue {
            var row: [String: JSONValue] = [
                "id": "local-1", "source": "cron", "started_at": .number(lastRun - 60), "ended_at": .null,
            ]
            row.merge(fields) { _, new in new }
            return .object(row)
        }
        // A blocked run: Hermes made the session, then never asked the agent anything. The activity
        // window still calls it active for five minutes.
        let blocked = try #require(
            RoutineRun(row: row(["is_active": true, "scheduler_owned": false, "message_count": 0])))
        #expect(blocked.status == .didNotRun)
        let owned = try #require(
            RoutineRun(row: row(["is_active": false, "scheduler_owned": true, "message_count": 4])))
        #expect(owned.status == .running)
        let cut = try #require(RoutineRun(row: row(["is_active": true, "scheduler_owned": false, "message_count": 4])))
        #expect(cut.status == .incomplete)
        // A gateway older than `scheduler_owned` has only the activity window to go on.
        #expect(try #require(RoutineRun(row: row(["is_active": true]))).status == .running)
    }
}

@MainActor
struct RoutineOutcomeTests {
    private func list(_ http: ScriptedHTTP) -> RoutineList {
        let auth = AuthSession(
            gateway: testGateway,
            tokens: TokenSet(
                accessToken: "a", refreshToken: "r", expiresAt: .distantFuture, provider: "basic", userID: "u"),
            store: MemoryTokenStore(), http: http)
        return RoutineList(profile: "scout", auth: { auth })
    }

    @Test func runNowSaysARunDidntStartAndWhy() async throws {
        let blocked = job(lastStatus: "blocked_config", lastError: "[blocked_config] \(notReady)")
        let http = ScriptedHTTP { request in
            if request.url?.path.hasSuffix("/trigger") == true { return (200, text(blocked)) }
            return (200, text([job()]))
        }
        let routines = list(http)
        await routines.refresh()
        routines.runNow(routines.routines[0])
        try await waitUntilOnMain { routines.outcomes["brief"] != nil }
        #expect(routines.outcomes["brief"] == .init(succeeded: false, message: "It didn't run: \(notReady)"))
    }

    @Test func pastRunsSayWhatTheJobSaysOfItsNewestRun() async throws {
        let runs: JSONValue = [
            "runs": [
                [
                    "id": "local-2", "source": "cron", "started_at": .number(lastRun - 60), "ended_at": .null,
                    "is_active": true, "scheduler_owned": false, "message_count": 0,
                ],
                [
                    "id": "local-1", "source": "cron", "started_at": .number(lastRun - 86_400),
                    "ended_at": .number(lastRun - 86_000), "end_reason": "cron_complete", "message_count": 3,
                ],
            ]
        ]
        let blocked = job(lastStatus: "blocked_config", lastError: "[blocked_config] \(notReady)")
        let http = ScriptedHTTP { request in
            if request.url?.path.hasSuffix("/runs") == true { return (200, text(runs)) }
            return (200, text([blocked]))
        }
        let routines = list(http)
        await routines.refresh()
        let found = try await routines.runs(of: routines.routines[0])
        #expect(found.map(\.status) == [.didNotRun, .finished])
        #expect(found[0].reason == notReady)
        #expect(found[1].reason == nil)
    }

    @Test func aFailedRunsSessionReadsFailedNotFinished() async throws {
        let runs: JSONValue = [
            "runs": [
                [
                    "id": "local-3", "source": "cron", "started_at": .number(lastRun - 60),
                    "ended_at": .number(lastRun - 5), "end_reason": "cron_complete", "message_count": 2,
                ]
            ]
        ]
        let failed = job(lastStatus: "error", lastError: "Provider timed out")
        let http = ScriptedHTTP { request in
            if request.url?.path.hasSuffix("/runs") == true { return (200, text(runs)) }
            return (200, text([failed]))
        }
        let routines = list(http)
        await routines.refresh()
        let found = try await routines.runs(of: routines.routines[0])
        #expect(found.map(\.status) == [.failed])
        #expect(found[0].reason == "Provider timed out")
    }

    @Test func aRunStartedSinceTheLastOneIsLeftAsItIs() async throws {
        // Running now: the job's last status is the run before it.
        let runs: JSONValue = [
            "runs": [
                [
                    "id": "local-4", "source": "cron", "started_at": .number(lastRun + 600), "ended_at": .null,
                    "is_active": true, "scheduler_owned": true, "message_count": 1,
                ]
            ]
        ]
        let failed = job(lastStatus: "error", lastError: "Provider timed out")
        let http = ScriptedHTTP { request in
            if request.url?.path.hasSuffix("/runs") == true { return (200, text(runs)) }
            return (200, text([failed]))
        }
        let routines = list(http)
        await routines.refresh()
        let found = try await routines.runs(of: routines.routines[0])
        #expect(found.map(\.status) == [.running])
        #expect(found[0].reason == nil)
    }

    @Test func theDemoShowsARunThatDidntStart() async throws {
        let routines = DemoRoutines.list(for: "atlas", now: .now, runTime: .zero)
        let calendar = try #require(routines.routines.first { $0.lastRunBlocked })
        routines.runNow(calendar)
        try await waitUntilOnMain { routines.outcomes[calendar.id] != nil }
        #expect(routines.outcomes[calendar.id]?.succeeded == false)
        let runs = try await routines.runs(of: calendar)
        #expect(runs.first?.status == .didNotRun)
        #expect(runs.first?.reason != nil)
    }
}
