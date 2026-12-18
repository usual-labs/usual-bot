import Foundation
import Testing

@testable import HermesKit

/// `sends`: each message you send counts once, wherever it went from, and the iPhone taps for
/// each (`ConversationHaptics`). A send that's refused doesn't count.
@MainActor
struct SendCountTests {
    private static let ready: JSONValue = [
        "jsonrpc": "2.0", "method": "event",
        "params": ["type": "gateway.ready", "payload": ["session_authority": true, "replay_epoch": "e1"]],
    ]
    private let idle: JSONValue = ["session_id": "local-chat", "running": false, "display_messages": [], "pending": []]
    private let cached = CachedThread(state: ThreadState(), lastViewed: nil, unreadCount: 0)

    private func attached() async throws -> (ChatThread, ScriptedGateway, Task<Void, Never>) {
        let gateway = ScriptedGateway()
        let channel = JSONRPCChannel(socket: gateway.socket, heartbeatInterval: .noProbe, probeAfter: .noProbe)
        await channel.start()
        try gateway.socket.deliver(Self.ready)
        #expect(try await channel.waitUntilReady().dialect == .canonical)
        let thread = ChatThread(contactID: "scout", cached: cached, channel: { channel })
        let events = channel.events
        let routing = Task { @MainActor in for await event in events { thread.apply(event) } }
        thread.open(knownID: "local-chat", dialect: .canonical)
        _ = try await gateway.answer(0, method: "session.resume", result: idle)
        try await waitUntilOnMain { thread.isAttached }
        return (thread, gateway, routing)
    }

    @Test func aMessageCountsOnceAndTheShareSheetHearsOfItOnce() async throws {
        let (thread, _, routing) = try await attached()
        defer { routing.cancel() }
        var heard = 0
        thread.messageSent = { heard += 1 }
        thread.send("Check the backups")
        #expect(thread.sends == 1)
        #expect(heard == 1)
    }

    @Test func queueingWithNothingRunningSendsAndCountsOnce() async throws {
        let (thread, _, routing) = try await attached()
        defer { routing.cancel() }
        // `enqueue` hands it to `send` when there's nothing to queue behind.
        thread.enqueue("After that, the logs")
        #expect(thread.sends == 1)
    }

    @Test func aCommandOrSideQuestionCountsToo() async throws {
        let (thread, _, routing) = try await attached()
        defer { routing.cancel() }
        thread.send("/btw what time is it?")
        #expect(thread.sends == 1)
    }

    @Test func anEmptyMessageDoesNotCount() async throws {
        let (thread, _, routing) = try await attached()
        defer { routing.cancel() }
        thread.send("   ")
        #expect(thread.sends == 0)
    }

    @Test func offlineAMessageKeptToSendLaterCountsButACommandPutBackDoesNot() {
        let thread = ChatThread(contactID: "scout", cached: cached, channel: { nil })
        thread.send("Check the backups")
        #expect(thread.outbox.count == 1)
        #expect(thread.sends == 1)
        // Back in the box with a notice: refused.
        thread.send("/model opus")
        #expect(thread.sends == 1)
    }
}
