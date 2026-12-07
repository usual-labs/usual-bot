import Foundation
import Testing

@testable import HermesKit

/// A job as `cron/jobs.py` stores it: `next_run_at` carries the offset of the clock it runs on.
private func job(id: String = "brief", next: String? = "2026-12-08T08:00:00+00:00", zone: String? = nil) -> JSONValue {
    var fields: [String: JSONValue] = [
        "id": .string(id), "name": "Morning briefing", "prompt": "Produce a concise morning briefing",
        "schedule": ["kind": "cron", "expr": "0 8 * * *", "display": "0 8 * * *"],
        "schedule_display": "0 8 * * *", "enabled": true, "state": "scheduled",
        "next_run_at": next.map(JSONValue.string) ?? .null, "deliver": "bot-chat:scout",
    ]
    if let zone { fields["timezone"] = .string(zone) }
    return .object(fields)
}

private func text(_ value: JSONValue) -> String {
    String(decoding: try! JSONEncoder().encode(value), as: UTF8.self)
}

private func body(_ request: URLRequest) -> JSONValue? {
    request.httpBody.flatMap { try? JSONDecoder().decode(JSONValue.self, from: $0) }
}

private let berlin = TimeZone(identifier: "Europe/Berlin")!
private let posix = Locale(identifier: "en_US_POSIX")

/// The time format puts a narrow no-break space before AM and PM.
private func plain(_ text: String) -> String { text.replacingOccurrences(of: "\u{202F}", with: " ") }

struct RoutineClockTests {
    @Test func aJobPinnedToAZoneRunsOnThatClock() throws {
        let routine = try #require(Routine(job: job(next: "2026-12-08T08:00:00-05:00", zone: "America/New_York")))
        #expect(routine.timeZone?.identifier == "America/New_York")
    }

    @Test func otherwiseItsNextRunSaysTheGatewaysOffset() throws {
        // Seen on a UTC gateway: "Every day at 8:00 AM" ran at 9:00 in Berlin.
        let routine = try #require(Routine(job: job()))
        #expect(routine.timeZone?.secondsFromGMT() == 0)
        #expect(try #require(Routine(job: job(next: "2026-12-08T08:00:00Z"))).timeZone?.secondsFromGMT() == 0)
        #expect(try #require(Routine(job: job(next: nil))).timeZone == nil)
    }

    @Test func aClockIsNamedOnlyWhenItIsntTheDevices() throws {
        let utc = try #require(Routine(job: job()))
        #expect(utc.otherClock(from: berlin)?.secondsFromGMT() == 0)
        #expect(utc.otherClock(from: TimeZone(identifier: "Europe/London")!) == nil)  // GMT in December.
        let local = try #require(Routine(job: job(next: "2026-12-08T08:00:00+01:00")))
        #expect(local.otherClock(from: berlin) == nil)
        let pinned = try #require(Routine(job: job(next: "2026-12-08T08:00:00+01:00", zone: "Europe/Berlin")))
        #expect(pinned.otherClock(from: berlin) == nil)
    }

    @Test func timesOnAnotherClockSayWhichOne() {
        let utc = TimeZone(secondsFromGMT: 0)!
        #expect(plain(RoutineSchedule.plainWords("0 8 * * *", clock: utc, locale: posix)) == "Every day at 8:00 AM UTC")
        #expect(
            plain(RoutineSchedule.plainWords("30 7 * * 1-5", clock: TimeZone(identifier: "UTC")!, locale: posix))
                == "Weekdays at 7:30 AM UTC")
        #expect(
            plain(RoutineSchedule.plainWords("0 9 * * 1", clock: TimeZone(secondsFromGMT: 3600)!, locale: posix))
                == "Every Monday at 9:00 AM GMT+1")
        #expect(plain(RoutineSchedule.plainWords("0 8 * * *", clock: nil, locale: posix)) == "Every day at 8:00 AM")
        // No time of day, nothing to name.
        #expect(RoutineSchedule.plainWords("every 120m", clock: utc, locale: posix) == "Every 2 hours")
    }

    @Test func aNewRoutineRunsOnTheDevicesClock() {
        let draft = RoutineDraft(prompt: "Check the build", schedule: "0 9 * * *")
        #expect(draft.createBody(profile: "scout", timeZone: berlin)["timezone"] == "Europe/Berlin")
    }
}

@MainActor
struct RoutineClockGatewayTests {
    private func list(_ http: ScriptedHTTP) -> RoutineList {
        let auth = AuthSession(
            gateway: testGateway,
            tokens: TokenSet(
                accessToken: "a", refreshToken: "r", expiresAt: .distantFuture, provider: "basic", userID: "u"),
            store: MemoryTokenStore(), http: http)
        let list = RoutineList(profile: "scout", auth: { auth })
        list.deviceTimeZone = berlin
        return list
    }

    @Test func creatingSendsTheDevicesZone() async throws {
        let http = ScriptedHTTP { request in
            request.httpMethod == "POST" ? (200, text(job(zone: "Europe/Berlin"))) : (200, text([job()]))
        }
        _ = try await list(http).create(RoutineDraft(prompt: "Brief me", schedule: "0 8 * * *"))
        #expect(body(http.requests[0])?["timezone"] == "Europe/Berlin")
    }

    @Test func aTemplatesRoutineIsSetToTheDevicesClock() async throws {
        // Hermes's instantiate takes only the template's fields, so the zone follows in an edit.
        let pinned = job(next: "2026-12-08T08:00:00+01:00", zone: "Europe/Berlin")
        let http = ScriptedHTTP { request in
            let path = request.url?.path ?? ""
            if path.hasSuffix("/instantiate") { return (200, text(job())) }
            if request.httpMethod == "PUT" { return (200, text(pinned)) }
            return (200, text([pinned]))
        }
        let routines = list(http)
        let template = RoutineTemplate(
            key: "morning-brief", title: "Morning briefing", summary: "",
            fields: [.init(name: "time", kind: .time, label: "What time?", defaultValue: "08:00")],
            scheduleTemplate: "{minute} {hour} * * *")
        let made = try await routines.create(from: template, values: ["time": "08:00"], delivery: .thisChat)

        let put = try #require(http.requests.first { $0.httpMethod == "PUT" })
        #expect(put.url?.path == "/api/cron/jobs/brief")
        #expect(body(put) == ["updates": ["timezone": "Europe/Berlin"]])
        #expect(made.routine.timeZone?.identifier == "Europe/Berlin")
        #expect(made.routine.otherClock(from: berlin) == nil)
    }

    @Test func aGatewayThatRefusesTheZoneStillKeepsTheRoutine() async throws {
        let http = ScriptedHTTP { request in
            let path = request.url?.path ?? ""
            if path.hasSuffix("/instantiate") { return (200, text(job())) }
            if request.httpMethod == "PUT" {
                return (400, #"{"detail":"Cron job field(s) cannot be updated: timezone"}"#)
            }
            return (200, text([job()]))
        }
        let routines = list(http)
        let template = RoutineTemplate(
            key: "morning-brief", title: "Morning briefing", summary: "",
            fields: [.init(name: "time", kind: .time, label: "What time?", defaultValue: "08:00")],
            scheduleTemplate: "{minute} {hour} * * *")
        let made = try await routines.create(from: template, values: ["time": "08:00"], delivery: .thisChat)
        #expect(made.routine.id == "brief")
        // It runs on the gateway's clock, and says so.
        #expect(made.routine.otherClock(from: berlin)?.secondsFromGMT() == 0)
    }

    @Test func theDemoKeepsTheZoneItIsGiven() async throws {
        let routines = RoutineList.sample([])
        routines.deviceTimeZone = berlin
        let made = try await routines.create(RoutineDraft(prompt: "Brief me", schedule: "0 8 * * *"))
        #expect(made?.timeZone?.identifier == "Europe/Berlin")
    }
}
