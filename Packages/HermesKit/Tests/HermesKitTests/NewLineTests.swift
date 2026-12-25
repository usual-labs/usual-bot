import Foundation
import Observation
import Synchronization
import Testing

@testable import HermesKit

@MainActor
struct NewLineTests {
    private func item(_ id: Int, _ content: TranscriptItem.Content, at seconds: TimeInterval) -> TranscriptItem {
        TranscriptItem(id: id, content: content, date: Date(timeIntervalSince1970: seconds))
    }

    private var items: [TranscriptItem] {
        [
            item(0, .assistant("Old"), at: 900),
            item(1, .user("Question"), at: 1_100),
            item(2, .assistant("New 1"), at: 1_200),
            item(3, .assistant("New 2"), at: 1_300),
        ]
    }

    /// The same messages as the gateway sends them, numbered 0 to 3.
    private var history: ThreadState {
        ThreadState(
            history: [
                HistoryMessage(role: "assistant", text: "Old", timestamp: 900),
                HistoryMessage(role: "user", text: "Question", timestamp: 1_100),
                HistoryMessage(role: "assistant", text: "New 1", timestamp: 1_200),
                HistoryMessage(role: "assistant", text: "New 2", timestamp: 1_300),
            ], running: false)
    }

    @Test func goesAboveTheFirstReplyAfterYouLastLooked() {
        let line = NewLine.unread(count: 2, since: Date(timeIntervalSince1970: 1_000))
        #expect(line?.itemID(in: items) == 2)
    }

    @Test func withoutAReadTimeCountsBackFromTheNewest() {
        #expect(NewLine.unread(count: 1, since: nil)?.itemID(in: items) == 3)
        #expect(NewLine.unread(count: 9, since: nil)?.itemID(in: items) == 0)
    }

    @Test func nothingUnreadHasNoLine() {
        #expect(NewLine.unread(count: 0, since: .now) == nil)
    }

    @Test func comingOnScreenKeepsTheLineWhileYouRead() {
        let thread = ChatThread.sample("atlas", state: history)
        thread.lastViewed = Date(timeIntervalSince1970: 1_000)
        thread.unreadCount = 2

        thread.isVisible = true
        #expect(thread.unreadCount == 0)
        #expect(thread.newLine?.itemID(in: thread.state.items) == 2)
        // Still on screen: the line stays where it was.
        thread.isVisible = true
        #expect(thread.newLine?.itemID(in: thread.state.items) == 2)

        _ = thread.opened()
        #expect(thread.newLine?.itemID(in: thread.state.items) == 2)

        // The window went behind another and came back, nothing new meanwhile: the line stays.
        thread.isVisible = false
        thread.isVisible = true
        #expect(thread.newLine?.itemID(in: thread.state.items) == 2)

        // Opened again later with nothing new: no line.
        thread.isVisible = false
        thread.isVisible = true
        _ = thread.opened()
        #expect(thread.newLine == nil)
    }

    /// iPhone: back from a page pushed over the chat, still on screen, the chat is opened again
    /// with nothing new, and the line goes, as before. A window of its own (`again`) keeps it.
    @Test func openingAgainWhileOnScreenClearsTheLine() {
        let thread = ChatThread.sample("atlas", state: history)
        thread.lastViewed = Date(timeIntervalSince1970: 1_000)
        thread.unreadCount = 2
        thread.isVisible = true
        _ = thread.opened()
        _ = thread.opened(again: true)
        #expect(thread.newLine?.itemID(in: thread.state.items) == 2)
        #expect(thread.openingLine?.itemID(in: thread.state.items) == 2)
        _ = thread.opened()
        #expect(thread.newLine == nil)
    }

    @Test func openingAChatWithNoLineDoesNotRedrawIt() {
        let thread = ChatThread.sample("atlas", state: history)
        thread.isVisible = true
        _ = thread.opened()
        // A chat kept built out of sight is opened each time it's shown again; with no line to
        // move, nothing that draws it may change.
        let redrawn = Mutex(false)
        withObservationTracking {
            _ = thread.newLine
        } onChange: {
            redrawn.withLock { $0 = true }
        }
        thread.isVisible = false
        thread.isVisible = true
        _ = thread.opened()
        #expect(thread.newLine == nil)
        #expect(!redrawn.withLock { $0 })
    }

    @Test func aLineMovedByNewRepliesStillGoesOnTheNextOpening() {
        let thread = ChatThread.sample("atlas", state: history)
        thread.lastViewed = Date(timeIntervalSince1970: 1_250)
        thread.unreadCount = 1
        thread.isVisible = true
        _ = thread.opened()
        // Back to the window with a reply unread, then to another chat and back with none.
        thread.isVisible = false
        thread.unreadCount = 1
        thread.isVisible = true
        thread.isVisible = false
        thread.isVisible = true
        _ = thread.opened()
        #expect(thread.newLine == nil)
    }

    @Test func openingBeforeComingOnScreenStillPlacesIt() {
        let thread = ChatThread.sample("atlas", state: history)
        thread.lastViewed = Date(timeIntervalSince1970: 1_000)
        thread.unreadCount = 2
        _ = thread.opened()
        thread.isVisible = true
        #expect(thread.newLine?.itemID(in: thread.state.items) == 2)
    }

    /// What the chat opens at is the same whichever comes first: the view opening it (the Mac app
    /// not yet active) or the chat counting as looked at, which marks the replies read.
    @Test func theOpeningLineIsTheSameEitherWay() {
        let thread = ChatThread.sample("atlas", state: history)
        thread.lastViewed = Date(timeIntervalSince1970: 1_250)
        thread.unreadCount = 1
        #expect(thread.openingLine?.itemID(in: thread.state.items) == 3)
        _ = thread.opened()
        #expect(thread.newLine?.itemID(in: thread.state.items) == 3)
        thread.isVisible = true
        #expect(thread.openingLine?.itemID(in: thread.state.items) == 3)
        #expect(thread.newLine?.itemID(in: thread.state.items) == 3)

        let other = ChatThread.sample("forge", state: history)
        other.lastViewed = Date(timeIntervalSince1970: 1_250)
        other.unreadCount = 1
        other.isVisible = true
        #expect(other.openingLine?.itemID(in: other.state.items) == 3)
        _ = other.opened()
        #expect(other.openingLine?.itemID(in: other.state.items) == 3)
    }

    /// A kept Mac chat left for another, then shown again: the unread line is gone unless replies
    /// came while it was away, which place a new one. A window of its own (`again`) still keeps
    /// the line it had.
    @Test func showingAKeptChatAgainClearsTheLineUnlessRepliesCame() {
        let thread = ChatThread.sample("atlas", state: history)
        thread.lastViewed = Date(timeIntervalSince1970: 1_000)
        thread.unreadCount = 2
        thread.isVisible = true
        _ = thread.opened()
        thread.isVisible = false
        thread.left()
        thread.isVisible = true
        _ = thread.opened(again: true)
        #expect(thread.newLine == nil)
        #expect(thread.openingLine == nil)

        // A reply came while it was hidden: the line goes above it, and the chat opens there.
        thread.isVisible = false
        thread.left()
        thread.lastViewed = Date(timeIntervalSince1970: 1_250)
        thread.unreadCount = 1
        #expect(thread.openingLine?.itemID(in: thread.state.items) == 3)
        _ = thread.opened(again: true)
        thread.isVisible = true
        #expect(thread.newLine?.itemID(in: thread.state.items) == 3)

        thread.isVisible = false
        _ = thread.opened()
        #expect(thread.newLine == nil)
    }

    /// A window of its own beside the main window's copy: opening it (`again`) keeps the line.
    @Test func aWindowOfItsOwnKeepsTheLine() {
        let thread = ChatThread.sample("atlas", state: history)
        thread.lastViewed = Date(timeIntervalSince1970: 1_000)
        thread.unreadCount = 2
        thread.isVisible = true
        _ = thread.opened()
        _ = thread.opened(again: true)
        #expect(thread.newLine?.itemID(in: thread.state.items) == 2)
    }

    @Test func markedUnreadFromAMessageGoesAboveIt() {
        let thread = ChatThread.sample("atlas", state: history)
        thread.isVisible = true
        thread.markUnread(from: thread.state.items[1])
        thread.isVisible = false

        thread.isVisible = true
        _ = thread.opened()
        #expect(thread.newLine?.itemID(in: thread.state.items) == 1)
    }

    /// Another chat taking this one's place, then this kept Mac chat shown again (`opened(again:)`).
    /// On `main` the NEW line is still there.
    @Test func leavingAChatClearsTheLineWhenItIsShownAgain() {
        let thread = ChatThread.sample("atlas", state: history)
        thread.lastViewed = Date(timeIntervalSince1970: 1_000)
        thread.unreadCount = 2
        thread.isVisible = true
        _ = thread.opened()
        #expect(thread.newLine?.itemID(in: thread.state.items) == 2)

        thread.isVisible = false
        thread.left()
        #expect(thread.newLine == nil)
        thread.isVisible = true
        _ = thread.opened(again: true)
        #expect(thread.newLine == nil)
    }

    @Test func repliesWhileAChatWasAwayPlaceANewLine() {
        let thread = ChatThread.sample("atlas", state: history)
        thread.lastViewed = Date(timeIntervalSince1970: 1_000)
        thread.unreadCount = 2
        thread.isVisible = true
        _ = thread.opened()

        thread.isVisible = false
        thread.left()
        thread.lastViewed = Date(timeIntervalSince1970: 1_250)
        thread.unreadCount = 1
        thread.isVisible = true
        _ = thread.opened(again: true)
        #expect(thread.newLine?.itemID(in: thread.state.items) == 3)
    }

    @Test func theWindowGoingBackAndFrontKeepsTheChatsLine() {
        let thread = ChatThread.sample("atlas", state: history)
        thread.lastViewed = Date(timeIntervalSince1970: 1_000)
        thread.unreadCount = 2
        thread.isVisible = true
        _ = thread.opened()

        // ⌘-Tab: the window is no longer looked at, then it is again. The chat is not opened again.
        thread.isVisible = false
        thread.isVisible = true
        #expect(thread.newLine?.itemID(in: thread.state.items) == 2)
    }

    /// Open in a window of its own too, and the main window goes to another chat: the main
    /// window's copy is left, but the window of its own still shows the line.
    @Test func leavingTheMainWindowsCopyKeepsTheLineInAWindowOfItsOwn() {
        let thread = ChatThread.sample("atlas", state: history)
        thread.lastViewed = Date(timeIntervalSince1970: 1_000)
        thread.unreadCount = 2
        thread.isVisible = true
        _ = thread.opened()
        thread.left()
        #expect(thread.newLine?.itemID(in: thread.state.items) == 2)
    }

    @Test func markedUnreadLineSurvivesLeavingTheChat() {
        let thread = ChatThread.sample("atlas", state: history)
        thread.isVisible = true
        thread.markUnread(from: thread.state.items[1])
        thread.isVisible = false
        thread.isVisible = true
        _ = thread.opened()
        #expect(thread.newLine?.itemID(in: thread.state.items) == 1)
        #expect(thread.newLine?.isReturnPoint == true)

        thread.isVisible = false
        thread.left()
        thread.isVisible = true
        _ = thread.opened(again: true)
        #expect(thread.newLine?.itemID(in: thread.state.items) == 1)
        #expect(thread.newLine?.isReturnPoint == true)
    }
}

@MainActor
struct RoomNewLineTests {
    private let summaryJSON: JSONValue = [
        "room_id": "r1", "name": "Launch room",
        "members": [
            ["member_id": "m-scout", "profile": "scout", "handle": "scout", "display_name": "Scout"]
        ],
        "authority_gateway_id": "g1", "authority_epoch": 1, "revision": 1, "created_at": 1.0,
        "updated_at": 2.0, "idempotent": false, "latest_seq": 4,
    ]

    private func event(_ seq: Int, at seconds: TimeInterval) -> JSONValue {
        [
            "room_id": "r1", "seq": .number(Double(seq)), "event_id": .string("e\(seq)"),
            "kind": "message.member",
            "actor": ["kind": "member", "id": "m-scout"], "authority_epoch": 1,
            "payload": ["text": .string("Reply \(seq)")],
            "created_at": .number(seconds), "idempotent": false,
        ]
    }

    private func room(unread: Int) throws -> RoomThread {
        let summary = try #require(RoomSummary(summaryJSON))
        return RoomThread.sample(
            summary, events: [event(1, at: 900), event(2, at: 1_200), event(3, at: 1_300)], unread: unread)
    }

    /// Another chat taking the room's place: the room is no longer visible, then shown again.
    /// On `main` the line is still there until `opened()`, and a kept room shown again would keep it.
    @Test func leavingARoomClearsTheLineWhenItIsShownAgain() throws {
        let room = try room(unread: 2)
        room.isVisible = true
        room.opened()
        #expect(room.newLine != nil)

        room.isVisible = false
        room.left()
        #expect(room.newLine == nil)
        room.isVisible = true
        room.opened()
        #expect(room.newLine == nil)
    }

    @Test func repliesWhileARoomWasAwayPlaceANewLine() throws {
        let room = try room(unread: 2)
        room.isVisible = true
        room.opened()

        room.isVisible = false
        room.left()
        let arrived = Date().timeIntervalSince1970 + 10
        room.state.apply([RoomEvent(event(4, at: arrived))].compactMap { $0 })
        room.noteUnread(1)
        let firstNew = try #require(room.state.items.last?.id)
        room.isVisible = true
        room.opened()
        #expect(room.newLine?.itemID(in: room.state.items) == firstNew)
    }

    @Test func leavingTheMainWindowsCopyKeepsTheRoomsLineInAWindowOfItsOwn() throws {
        let room = try room(unread: 2)
        room.isVisible = true
        room.opened()
        let line = room.newLine
        #expect(line != nil)
        room.left()
        #expect(room.newLine == line)
    }

    @Test func theWindowGoingBackAndFrontKeepsTheRoomsLine() throws {
        let room = try room(unread: 2)
        room.isVisible = true
        room.opened()
        let line = room.newLine

        room.isVisible = false
        room.isVisible = true
        #expect(room.newLine == line)
    }
}

/// `visibleContactID` naming another chat is leaving; `nil` is looking away (`AppModel`).
@MainActor
struct NewLineLeavingModelTests {
    private let history = ThreadState(
        history: [
            HistoryMessage(role: "user", text: "Question", timestamp: 1_100),
            HistoryMessage(role: "assistant", text: "New 1", timestamp: 1_200),
            HistoryMessage(role: "assistant", text: "New 2", timestamp: 1_300),
        ], running: false)

    private func model() -> AppModel {
        AppModel(
            tokenStore: MemoryTokenStore(), http: ScriptedHTTP { _ in (200, "{}") },
            defaults: UserDefaults(suiteName: UUID().uuidString)!,
            cache: OfflineCache(directory: .temporaryDirectory.appending(path: UUID().uuidString)),
            makeSocket: { _ in FakeSocket() })
    }

    @Test func anotherChatTakingThisOnesPlaceClearsTheLine() {
        let model = model()
        let atlas = ChatThread.sample("atlas", state: history)
        atlas.lastViewed = Date(timeIntervalSince1970: 1_000)
        atlas.unreadCount = 2
        model.threads["atlas"] = atlas
        model.threads["ops"] = ChatThread.sample("ops", state: ThreadState())
        model.visibleContactID = "atlas"
        _ = atlas.opened()
        #expect(atlas.newLine != nil)

        model.visibleContactID = "ops"
        #expect(atlas.newLine == nil)
        model.visibleContactID = "atlas"
        _ = atlas.opened(again: true)
        #expect(atlas.newLine == nil)
    }

    @Test func lookingAwayKeepsTheLine() {
        let model = model()
        let atlas = ChatThread.sample("atlas", state: history)
        atlas.lastViewed = Date(timeIntervalSince1970: 1_000)
        atlas.unreadCount = 2
        model.threads["atlas"] = atlas
        model.visibleContactID = "atlas"
        _ = atlas.opened()
        let line = atlas.newLine

        model.visibleContactID = nil
        #expect(atlas.newLine == line)
        model.visibleContactID = "atlas"
        #expect(atlas.newLine == line)
    }

    @Test func anotherChatTakingARoomsPlaceClearsTheLine() throws {
        let model = model()
        let summary = try #require(
            RoomSummary([
                "room_id": "r1", "name": "Launch room",
                "members": [
                    ["member_id": "m-scout", "profile": "scout", "handle": "scout", "display_name": "Scout"]
                ],
                "authority_gateway_id": "g1", "authority_epoch": 1, "revision": 1, "created_at": 1.0,
                "updated_at": 2.0, "idempotent": false, "latest_seq": 3,
            ]))
        let id = Contact(room: summary).id
        let room = RoomThread.sample(
            summary,
            events: [
                [
                    "room_id": "r1", "seq": 1, "event_id": "e1", "kind": "message.member",
                    "actor": ["kind": "member", "id": "m-scout"], "authority_epoch": 1,
                    "payload": ["text": "One"], "created_at": 1_200, "idempotent": false,
                ],
                [
                    "room_id": "r1", "seq": 2, "event_id": "e2", "kind": "message.member",
                    "actor": ["kind": "member", "id": "m-scout"], "authority_epoch": 1,
                    "payload": ["text": "Two"], "created_at": 1_300, "idempotent": false,
                ],
            ], unread: 2)
        model.rooms[id] = room
        model.threads["ops"] = ChatThread.sample("ops", state: ThreadState())
        model.visibleContactID = id
        room.opened()
        #expect(room.newLine != nil)

        model.visibleContactID = "ops"
        #expect(room.newLine == nil)
        model.visibleContactID = id
        room.opened()
        #expect(room.newLine == nil)
    }
}
