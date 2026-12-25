import Foundation
import Testing

@testable import HermesKit

/// An Inbox backend that answers from memory, and can refuse a mark.
@MainActor
private final class FakeInbox: InboxBackend {
    var listed: [String: [InboxResult]] = [:]
    var refusesMarks = false
    var marks: [(String, Bool)] = []

    func list(profile: String) async throws -> [InboxResult]? { listed[profile] }

    func mark(_ result: InboxResult, read: Bool) async throws {
        marks.append((result.id, read))
        if refusesMarks { throw GatewayError.timedOut }
    }

    func messages(of result: InboxResult) async throws -> [HistoryMessage] { [] }

    func attach(_ result: InboxResult) async throws -> BotChat.Opened {
        BotChat.Opened(sessionID: result.sessionID, history: [], running: false, historyOmitted: false)
    }

    func submit(_ text: String, sessionID: String) async throws -> String? { nil }

    func detach(sessionID: String) async {}
}

private func result(_ session: String, profile: String = "atlas", hoursAgo: Double = 1, unread: Bool = false)
    -> InboxResult
{
    InboxResult(
        profile: profile, sessionID: session, routineID: "papers", routineName: "Papers",
        delivered: Date(timeIntervalSince1970: 1_800_000_000 - hoursAgo * 3600), preview: "Two **papers**.",
        unread: unread)
}

@MainActor
struct RoutineInboxTests {
    @Test func readsAnInboxListItem() throws {
        let row: JSONValue = [
            "session_id": "local-1", "job_id": "abc", "job_name": "Morning brief", "delivered_at": 1_800_000_000,
            "preview": "All **quiet**.", "unread": true, "running": false,
        ]
        let item = try #require(InboxResult(row: row, profile: "atlas"))
        #expect(item.id == "atlas/local-1")
        #expect(item.routineName == "Morning brief")
        #expect(item.unread)
        #expect(item.line == "All quiet.")
        #expect(InboxResult(row: ["job_id": "abc"], profile: "atlas") == nil)
    }

    @Test func listsEveryBotNewestFirstAndHidesWithoutTheMethod() async {
        let backend = FakeInbox()
        backend.listed = [
            "atlas": [result("a1", hoursAgo: 5)], "ops": [result("o1", profile: "ops", hoursAgo: 1, unread: true)],
        ]
        let inbox = RoutineInbox(backend: backend)
        // "tutor" answers nothing: a gateway without `inbox.list`.
        await inbox.refresh(profiles: ["atlas", "ops", "tutor"])
        #expect(inbox.results.map(\.sessionID) == ["o1", "a1"])
        #expect(inbox.profiles == ["atlas", "ops"])
        #expect(inbox.unreadCount == 1)
        #expect(inbox.isAvailable)

        let older = RoutineInbox(backend: FakeInbox())
        await older.refresh(profiles: ["atlas"])
        #expect(!older.isAvailable)
    }

    @Test func readingOneBotKeepsTheOthersResults() async {
        let backend = FakeInbox()
        backend.listed = [
            "atlas": [result("a1", hoursAgo: 5)], "ops": [result("o1", profile: "ops", hoursAgo: 1, unread: true)],
        ]
        let inbox = RoutineInbox(backend: backend)
        await inbox.refresh(profiles: ["atlas", "ops"])
        backend.listed["ops"] = [result("o2", profile: "ops", hoursAgo: 0, unread: true)]
        await inbox.refresh(profiles: ["ops"])
        #expect(inbox.results.map(\.sessionID) == ["o2", "a1"])
        #expect(inbox.profiles == ["atlas", "ops"])
        #expect(inbox.unreadCount == 1)
    }

    @Test func announcesOnlyResultsAfterTheFirstRead() async {
        let backend = FakeInbox()
        backend.listed = ["atlas": [result("a1", unread: true)]]
        let inbox = RoutineInbox(backend: backend)
        var announced: [String] = []
        inbox.announce = { announced.append($0.sessionID) }
        await inbox.refresh(profiles: ["atlas"])
        #expect(announced.isEmpty)
        backend.listed["atlas"] = [result("a2", hoursAgo: 0, unread: true), result("a1", unread: true)]
        await inbox.refresh(profiles: ["atlas"])
        #expect(announced == ["a2"])
    }

    @Test func markingReadRollsBackWhenRefused() async throws {
        let backend = FakeInbox()
        backend.listed = ["atlas": [result("a1", unread: true)]]
        backend.refusesMarks = true
        let inbox = RoutineInbox(backend: backend)
        await inbox.refresh(profiles: ["atlas"])
        inbox.mark(inbox.results[0])
        #expect(inbox.unreadCount == 0)
        try await waitUntilOnMain { inbox.unreadCount == 1 }
        #expect(backend.marks.map { $0.1 } == [true])
    }

    @Test func aMarkWinsOverAListReadBeforeIt() async throws {
        let backend = FakeInbox()
        backend.listed = ["atlas": [result("a1", unread: true)]]
        let inbox = RoutineInbox(backend: backend)
        await inbox.refresh(profiles: ["atlas"])
        inbox.mark(inbox.results[0])
        // The gateway's list still says unread: the mark hasn't reached it.
        await inbox.refresh(profiles: ["atlas"])
        #expect(inbox.unreadCount == 0)
    }

    @Test func inboxIsADeliveryChoice() {
        #expect(RoutineDelivery(deliver: "inbox", profile: "atlas") == .inbox)
        #expect(RoutineDelivery.inbox.value(profile: "atlas") == "inbox")
        #expect(RoutineDelivery.places("inbox,telegram", profile: "atlas") == "the Inbox and Telegram")
    }

    @Test func deliveryTargetsKeepOnlyMessagingApps() {
        let answer: JSONValue = [
            "targets": [
                ["id": "local", "name": "Local (save only)", "home_target_set": true],
                ["id": "telegram", "name": "Telegram", "home_target_set": true],
                ["id": "discord", "name": "Discord", "home_target_set": false],
                ["id": "bot-chat:atlas", "name": "Bot Chat (atlas)", "home_target_set": true],
            ]
        ]
        let apps = DeliveryTarget.apps(answer)
        #expect(apps.map(\.id) == ["telegram", "discord"])
        #expect(apps.map(\.hasHome) == [true, false])
    }
}
