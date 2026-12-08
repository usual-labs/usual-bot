import Foundation
import Testing

@testable import HermesKit

/// Messages written while the chat can't reach the gateway (`ChatThread+Outbox.swift`).
@MainActor
struct OutboxTests {
    private static let ready: JSONValue = [
        "jsonrpc": "2.0", "method": "event",
        "params": ["type": "gateway.ready", "payload": ["session_authority": true, "replay_epoch": "e1"]],
    ]
    private let idle: JSONValue = ["session_id": "local-chat", "running": false, "display_messages": [], "pending": []]
    private let cached = CachedThread(state: ThreadState(), lastViewed: nil, unreadCount: 0)

    /// A chat shown from the offline cache, on a gateway's listener it hasn't attached to yet.
    private func reconnecting() async throws -> (ChatThread, ScriptedGateway, Task<Void, Never>) {
        let gateway = ScriptedGateway()
        let channel = JSONRPCChannel(socket: gateway.socket, heartbeatInterval: .noProbe, probeAfter: .noProbe)
        await channel.start()
        try gateway.socket.deliver(Self.ready)
        #expect(try await channel.waitUntilReady().dialect == .canonical)
        let thread = ChatThread(contactID: "scout", cached: cached, channel: { channel })
        let events = channel.events
        let routing = Task { @MainActor in for await event in events { thread.apply(event) } }
        return (thread, gateway, routing)
    }

    private func attach(_ thread: ChatThread, _ gateway: ScriptedGateway) async throws {
        thread.open(knownID: "local-chat", dialect: .canonical)
        _ = try await gateway.answer(0, method: "session.resume", result: idle)
        try await waitUntilOnMain { thread.isAttached }
    }

    @Test func offlineAMessageWaitsInTheChatAndACommandStaysInTheBox() {
        let thread = ChatThread(contactID: "scout", cached: cached, channel: { nil })
        #expect(thread.canHold)
        #expect(!thread.canSend)

        thread.send("Check the backups")
        #expect(thread.outbox.map(\.text) == ["Check the backups"])
        #expect(thread.status(of: thread.outbox[0]) == .waitingForGateway)
        // It shows in the chat, not as sent and not in the queue above the box.
        #expect(thread.state.items.isEmpty)
        #expect(thread.queuedOnGateway.isEmpty)

        thread.send("/model opus")
        #expect(thread.outbox.count == 1)
        #expect(thread.prefill == "/model opus")
    }

    @Test func aChatStillLoadingForTheFirstTimeHoldsToo() {
        let thread = ChatThread(contactID: "scout", channel: { nil })
        thread.send("Hello")
        #expect(thread.outbox.map(\.text) == ["Hello"])
    }

    @Test func whatWaitedGoesInOrderUnderItsOwnIDOnceTheChatIsBack() async throws {
        let (thread, gateway, routing) = try await reconnecting()
        defer { routing.cancel() }
        thread.send("First")
        thread.send("Second")
        let ids = thread.outbox.map(\.id)
        #expect(ids.count == 2)

        try await attach(thread, gateway)
        let first = try await gateway.answer(1, method: "prompt.submit", result: ["status": "started"])
        #expect(first["text"] == "First")
        #expect(first["submission_id"]?.stringValue == ids[0])
        // A reply runs now, so the second joins the gateway's queue behind it.
        let second = try await gateway.answer(
            2, method: "prompt.submit", result: ["status": "queued", "admission_id": "adm-2"])
        #expect(second["submission_id"]?.stringValue == ids[1])
        try await waitUntilOnMain { thread.outbox.isEmpty }
        #expect(thread.state.items.map(\.content) == [.user("First")])
        #expect(thread.queuedOnGateway.map(\.text) == ["Second"])
    }

    @Test func aRefusedMessageIsNotSentAndHoldsTheOnesBehindIt() async throws {
        let (thread, gateway, routing) = try await reconnecting()
        defer { routing.cancel() }
        thread.send("First")
        thread.send("Second")
        try await attach(thread, gateway)
        _ = try await gateway.answer(1, method: "prompt.submit", error: (-32000, "queue_full"))
        try await waitUntilOnMain { thread.outbox.first?.outbox == .failed }
        guard case .notSent = thread.status(of: thread.outbox[0]) else {
            Issue.record("Expected Not sent")
            return
        }
        #expect(thread.status(of: thread.outbox[1]) == .waitingBehind)

        // Retry sends it again under the same ID, then the one behind it.
        try await waitUntilOnMain { !thread.isSendingOutbox }
        let id = thread.outbox[0].id
        thread.retry(thread.outbox[0])
        let again = try await gateway.answer(2, method: "prompt.submit", result: ["status": "started"])
        #expect(again["submission_id"]?.stringValue == id)
        let next = try await gateway.answer(
            3, method: "prompt.submit", result: ["status": "queued", "admission_id": "adm-2"])
        #expect(next["text"] == "Second")
    }

    @Test func deletingOrEditingAnUnsentMessageTakesItOut() {
        let thread = ChatThread(contactID: "scout", cached: cached, channel: { nil })
        thread.send("Typo here")
        thread.send("Keep this")
        thread.editUnsent(thread.outbox[0])
        #expect(thread.prefill == "Typo here")
        thread.deleteUnsent(thread.outbox[0])
        #expect(thread.outbox.isEmpty)
    }

    @Test func oneOnItsWayWhenTheAppQuitWaitsAgain() {
        let thread = ChatThread(contactID: "scout", cached: cached, channel: { nil })
        thread.restoreOutbox([QueuedMessage(id: "q1", text: "Hi", outbox: .sending)])
        thread.restoreOutbox([QueuedMessage(id: "q1", text: "Hi", outbox: .sending)])
        #expect(thread.outbox.map(\.id) == ["q1"])
        #expect(thread.outbox[0].outbox == .waiting)
    }

    @Test func theOutboxIsKeptWithTheDraftsAcrossLaunches() throws {
        let directory = FileManager.default.temporaryDirectory.appending(path: "usualbot-outbox-\(UUID().uuidString)")
        defer { try? FileManager.default.removeItem(at: directory) }
        let drafts = Drafts(directory: directory)
        drafts.load(for: testGateway)
        let thread = ChatThread(contactID: "scout", cached: cached, channel: { nil })
        thread.outboxChanged = { drafts[outbox: "scout"] = $0 }
        thread.send("Still here after a quit")

        let relaunched = Drafts(directory: directory)
        relaunched.load(for: testGateway)
        #expect(relaunched[outbox: "scout"].map(\.text) == ["Still here after a quit"])
        #expect(relaunched[outbox: "scout"].first?.outbox == .waiting)

        // Sent, it's gone from the file too.
        thread.deleteUnsent(thread.outbox[0])
        let again = Drafts(directory: directory)
        again.load(for: testGateway)
        #expect(again[outbox: "scout"].isEmpty)
    }
}
