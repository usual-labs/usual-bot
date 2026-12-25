import Foundation
import Testing

@testable import HermesKit

/// An Inbox backend that answers from memory, and can refuse a mark.
@MainActor
private final class FakeInbox: InboxBackend {
    var listed: [String: [InboxResult]] = [:]
    var refusesMarks = false
    var marks: [(String, Bool)] = []
    /// Holds the next `list` until `release`, so a second read can queue behind the first.
    var holdNext = false
    private var held: CheckedContinuation<Void, Never>?
    var isHeld: Bool { held != nil }

    func list(profile: String) async throws -> [InboxResult]? {
        if holdNext {
            holdNext = false
            await withCheckedContinuation { held = $0 }
        }
        return listed[profile]
    }

    func release() {
        held?.resume()
        held = nil
    }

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
        await inbox.refresh(profiles: ["atlas", "ops", "tutor"], full: true)
        #expect(inbox.results.map(\.sessionID) == ["o1", "a1"])
        #expect(inbox.profiles == ["atlas", "ops"])
        #expect(inbox.unreadCount == 1)
        #expect(inbox.isAvailable)

        let older = RoutineInbox(backend: FakeInbox())
        await older.refresh(profiles: ["atlas"], full: true)
        #expect(!older.isAvailable)
    }

    @Test func aFullReadDropsABotThatLeftTheList() async {
        let backend = FakeInbox()
        backend.listed = [
            "atlas": [result("a1", hoursAgo: 5)],
            "ops": [result("o1", profile: "ops", hoursAgo: 1, unread: true)],
            "tutor": [result("t1", profile: "tutor", hoursAgo: 2, unread: true)],
        ]
        let inbox = RoutineInbox(backend: backend)
        await inbox.refresh(profiles: ["atlas", "ops", "tutor"], full: true)
        #expect(inbox.unreadCount == 2)
        // The Bot left the roster: the next full read no longer asks for it.
        await inbox.refresh(profiles: ["atlas", "ops"], full: true)
        #expect(inbox.results.map(\.sessionID) == ["o1", "a1"])
        #expect(inbox.profiles == ["atlas", "ops"])
        #expect(inbox.unreadCount == 1)
    }

    @Test func aPartialReadQueuedDuringAFullReadStillDropsARemovedBot() async throws {
        let backend = FakeInbox()
        backend.listed = [
            "atlas": [result("a1", hoursAgo: 5)],
            "ops": [result("o1", profile: "ops", hoursAgo: 1, unread: true)],
            "tutor": [result("t1", profile: "tutor", hoursAgo: 2, unread: true)],
        ]
        let inbox = RoutineInbox(backend: backend)
        await inbox.refresh(profiles: ["atlas", "ops", "tutor"], full: true)
        backend.holdNext = true
        let full = Task { await inbox.refresh(profiles: ["atlas", "ops"], full: true) }
        try await waitUntilOnMain { backend.isHeld }
        let partial = Task { await inbox.refresh(profiles: ["ops"], full: false) }
        try await waitUntilOnMain { inbox.isReading }
        backend.release()
        await full.value
        await partial.value
        #expect(inbox.results.map(\.sessionID) == ["o1", "a1"])
        #expect(inbox.profiles == ["atlas", "ops"])
        #expect(inbox.unreadCount == 1)
    }

    @Test func readingOneBotKeepsTheOthersResults() async {
        let backend = FakeInbox()
        backend.listed = [
            "atlas": [result("a1", hoursAgo: 5)], "ops": [result("o1", profile: "ops", hoursAgo: 1, unread: true)],
        ]
        let inbox = RoutineInbox(backend: backend)
        await inbox.refresh(profiles: ["atlas", "ops"], full: true)
        backend.listed["ops"] = [result("o2", profile: "ops", hoursAgo: 0, unread: true)]
        await inbox.refresh(profiles: ["ops"], full: false)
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
        await inbox.refresh(profiles: ["atlas"], full: true)
        #expect(announced.isEmpty)
        backend.listed["atlas"] = [result("a2", hoursAgo: 0, unread: true), result("a1", unread: true)]
        await inbox.refresh(profiles: ["atlas"], full: true)
        #expect(announced == ["a2"])
    }

    @Test func markingReadRollsBackWhenRefused() async throws {
        let backend = FakeInbox()
        backend.listed = ["atlas": [result("a1", unread: true)]]
        backend.refusesMarks = true
        let inbox = RoutineInbox(backend: backend)
        await inbox.refresh(profiles: ["atlas"], full: true)
        inbox.mark(inbox.results[0])
        #expect(inbox.unreadCount == 0)
        try await waitUntilOnMain { inbox.unreadCount == 1 }
        #expect(backend.marks.map { $0.1 } == [true])
    }

    @Test func aMarkWinsOverAListReadBeforeIt() async throws {
        let backend = FakeInbox()
        backend.listed = ["atlas": [result("a1", unread: true)]]
        let inbox = RoutineInbox(backend: backend)
        await inbox.refresh(profiles: ["atlas"], full: true)
        inbox.mark(inbox.results[0])
        // The gateway's list still says unread: the mark hasn't reached it.
        await inbox.refresh(profiles: ["atlas"], full: true)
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
