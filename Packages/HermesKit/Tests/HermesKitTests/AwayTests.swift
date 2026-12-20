import Foundation
import Testing

@testable import HermesKit

/// A Mac you walked away from, with the app in front and a chat on screen, isn't reading it: what
/// lands meanwhile is unread there too, and isn't marked read for your other devices. The first
/// input after reads it, as opening it does. The idle clock is driven here (`awayNow`).
@MainActor
@Suite("Away from the Mac")
struct AwayTests {
    private final class Counter {
        var count = 0
    }

    private final class Clock {
        var away = false
    }

    private func makeModel() -> (AppModel, Clock) {
        let model = AppModel(
            tokenStore: MemoryTokenStore(), http: ScriptedHTTP { _ in (200, "{}") },
            defaults: UserDefaults(suiteName: UUID().uuidString)!,
            cache: OfflineCache(directory: .temporaryDirectory.appending(path: UUID().uuidString)),
            makeSocket: { _ in FakeSocket() })
        let clock = Clock()
        model.awayNow = { clock.away }
        model.setWindowFocused(true)
        return (model, clock)
    }

    private func chatOnScreen(in model: AppModel) -> (ChatThread, Counter) {
        let thread = ChatThread.sample("forge", state: ThreadState())
        let reads = Counter()
        thread.wasRead = { reads.count += 1 }
        model.threads["forge"] = thread
        model.visibleContactID = "forge"
        reads.count = 0
        return (thread, reads)
    }

    private func reply(_ thread: ChatThread, _ text: String) {
        thread.apply(GatewayEvent(type: "message.start", sessionID: "sample", seq: nil, payload: [:]))
        thread.apply(
            GatewayEvent(type: "message.complete", sessionID: "sample", seq: nil, payload: ["text": .string(text)]))
    }

    @Test func aChatOnScreenIsReadWhileYoureThere() {
        let (model, _) = makeModel()
        let (thread, reads) = chatOnScreen(in: model)
        reply(thread, "Done")
        #expect(thread.unreadCount == 0)
        #expect(reads.count == 1)
    }

    @Test func repliesWhileAwayStayUnreadAndWriteNoReadTime() {
        let (model, clock) = makeModel()
        let (thread, reads) = chatOnScreen(in: model)
        clock.away = true
        model.checkAway()
        #expect(model.isUserAway)

        reply(thread, "One")
        reply(thread, "Two")
        reply(thread, "Three")
        #expect(thread.unreadCount == 3)
        #expect(reads.count == 0)
        // Still away at the next roster read: nothing changes.
        model.reportFocus()
        #expect(thread.unreadCount == 3)
        #expect(reads.count == 0)
    }

    @Test func comingBackReadsTheChatOnceWithTheLineAboveWhatCameMeanwhile() throws {
        let (model, clock) = makeModel()
        let (thread, reads) = chatOnScreen(in: model)
        clock.away = true
        model.checkAway()
        reply(thread, "One")
        let first = try #require(thread.state.items.last?.id)
        reply(thread, "Two")
        reply(thread, "Three")

        clock.away = false
        model.checkAway()
        #expect(!model.isUserAway)
        #expect(thread.unreadCount == 0)
        #expect(reads.count == 1)
        #expect(thread.newLine?.itemID(in: thread.state.items) == first)
        // Coming back is said once.
        model.checkAway()
        model.reportFocus()
        #expect(reads.count == 1)
        #expect(thread.newLine?.itemID(in: thread.state.items) == first)
    }

    @Test func aChatInAWindowOfItsOwnIsntReadWhileAwayEither() {
        let (model, clock) = makeModel()
        let thread = ChatThread.sample("forge", state: ThreadState())
        model.threads["forge"] = thread
        model.windowShows("forge", window: "w1")
        #expect(thread.isVisible)
        clock.away = true
        model.checkAway()
        #expect(!thread.isVisible)
        reply(thread, "Done")
        #expect(thread.unreadCount == 1)
    }

    @Test func aRoomOnScreenStaysUnreadWhileAwayAndReadsOnReturn() async throws {
        let (model, clock) = makeModel()
        let gateway = ScriptedGateway()
        let channel = JSONRPCChannel(socket: gateway.socket, heartbeatInterval: .noProbe, probeAfter: .noProbe)
        await channel.start()
        let summary = try #require(RoomSummary(room))
        let id = Contact(room: summary).id
        let room = RoomThread(summary: summary, channel: { channel })
        model.rooms[id] = room
        model.visibleContactID = id
        #expect(room.isVisible)
        // The first load is the baseline.
        try await sync(room, gateway, from: 0, events: [roomReply(1)])

        clock.away = true
        model.checkAway()
        #expect(!room.isVisible)
        try await sync(room, gateway, from: 2, events: [roomReply(2)])
        #expect(room.unreadCount == 1)

        clock.away = false
        model.checkAway()
        #expect(room.isVisible)
        #expect(room.unreadCount == 0)
        #expect(room.newLine != nil)
    }

    @Test func theRoomIsStillKeptUpToDateWhileAway() {
        let (model, clock) = makeModel()
        model.visibleContactID = "room-x"
        clock.away = true
        model.checkAway()
        #expect(!model.isShown("room-x"))
        #expect(model.isOnScreen("room-x"))
    }

    @Test func theGatewayHearsNoChatWhileAway() {
        let (model, clock) = makeModel()
        clock.away = true
        model.checkAway()
        #expect(model.push.isAway())
        clock.away = false
        model.checkAway()
        #expect(!model.push.isAway())
    }

    // MARK: - Rooms

    private let room: JSONValue = [
        "room_id": "r1", "name": "Launch room",
        "members": [["member_id": "m-scout", "profile": "scout", "handle": "scout", "display_name": "Scout"]],
        "authority_gateway_id": "g1", "authority_epoch": 1, "revision": 3, "created_at": 1_792_700_000.0,
        "updated_at": 1_792_735_200.5, "idempotent": false, "latest_seq": 4,
    ]

    /// A reply from far in the future, so it's newer than any read time here.
    private func roomReply(_ seq: Int) -> JSONValue {
        [
            "room_id": "r1", "seq": .number(Double(seq)), "event_id": .string("e\(seq)"), "kind": "message.member",
            "actor": ["kind": "member", "id": "m-scout"], "authority_epoch": 1, "payload": ["text": "Found it"],
            "created_at": .number(4_000_000_000 + Double(seq)), "idempotent": false,
        ]
    }

    private func sync(_ room: RoomThread, _ gateway: ScriptedGateway, from index: Int, events: JSONValue)
        async throws
    {
        let finished = Task { await room.sync() }
        _ = try await gateway.answer(index, method: "groups.log", result: ["events": events, "has_more": false])
        _ = try await gateway.answer(
            index + 1, method: "groups.state",
            result: ["driver_status": ["running": true, "working": false, "pending_actions": []]])
        await finished.value
    }
}
