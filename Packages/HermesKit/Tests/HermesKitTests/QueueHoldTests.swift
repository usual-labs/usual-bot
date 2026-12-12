import Foundation
import Testing

@testable import HermesKit

/// Stop on Hermes 1.0: the gateway holds what's queued (`session.interrupt` `hold_queue`) until
/// Resume (`prompt.resume_queue`) or your next message. An older gateway gets none of it.
@MainActor
struct QueueHoldTests {
    private static let ready: JSONValue = [
        "jsonrpc": "2.0", "method": "event",
        "params": ["type": "gateway.ready", "payload": ["session_authority": true, "replay_epoch": "e1"]],
    ]

    private func open(resume: JSONValue) async throws -> (ChatThread, ScriptedGateway, Task<Void, Never>) {
        let gateway = ScriptedGateway()
        let channel = JSONRPCChannel(socket: gateway.socket, heartbeatInterval: .noProbe, probeAfter: .noProbe)
        await channel.start()
        try gateway.socket.deliver(Self.ready)
        #expect(try await channel.waitUntilReady().dialect == .canonical)
        let thread = ChatThread(contactID: "scout", channel: { channel })
        let events = channel.events
        let routing = Task { @MainActor in for await event in events { thread.apply(event) } }
        thread.open(knownID: "local-chat", dialect: .canonical)
        _ = try await gateway.answer(0, method: "session.resume", result: resume)
        try await waitUntilOnMain { thread.isAttached }
        return (thread, gateway, routing)
    }

    private func row(_ id: String, _ text: String, _ status: String) -> JSONValue {
        [
            "admission_id": .string("adm-\(id)"), "input_id": .string(id), "text": .string(text),
            "status": .string(status), "controls": ["steer", "replace"], "steering": false,
        ]
    }

    /// A running reply with "Then the logs" queued behind it. `held` is the snapshot's
    /// `queue_held`, which only a gateway that can hold the queue sends.
    private func running(held: Bool?) -> JSONValue {
        var snapshot: [String: JSONValue] = [
            "session_id": "local-chat", "running": true, "execution_generation": 4,
            "display_messages": [["role": "user", "text": "Start"]],
            "pending": [
                [
                    "admission_id": "adm-first", "input_id": "first", "text": "Start", "status": "started",
                    "controls": [], "steering": false,
                ],
                row("q1", "Then the logs", "queued"),
            ],
        ]
        if let held { snapshot["queue_held"] = .bool(held) }
        return .object(snapshot)
    }

    private func deliver(_ type: String, _ payload: JSONValue, seq: Int, to gateway: ScriptedGateway) throws {
        try gateway.socket.deliver([
            "jsonrpc": "2.0", "method": "event",
            "params": [
                "type": .string(type), "session_id": "local-chat", "replay_epoch": "s1",
                "seq": .number(Double(seq)), "execution_generation": 4, "payload": payload,
            ],
        ])
    }

    /// Stops the reply on a gateway that holds the queue, and has it say it does.
    private func stopAndHold() async throws -> (ChatThread, ScriptedGateway, Task<Void, Never>) {
        let (thread, gateway, routing) = try await open(resume: running(held: false))
        #expect(thread.queue.map(\.text) == ["Then the logs"])
        thread.stop()
        // Nothing is taken back first: the gateway holds it in the same step.
        let interrupt = try await gateway.answer(1, method: "session.interrupt", result: [:])
        #expect(interrupt["hold_queue"] == true)
        #expect(interrupt["execution_generation"] == 4)
        #expect(interrupt["profile"] == "scout")
        try deliver("message.complete", ["status": "interrupted"], seq: 10, to: gateway)
        try deliver(
            "session.info", ["pending": [row("q1", "Then the logs", "queued")], "running": false, "queue_held": true],
            seq: 11, to: gateway)
        try await waitUntilOnMain { !thread.state.isRunning && thread.queueHeldByStop }
        return (thread, gateway, routing)
    }

    @Test func stopHoldsTheQueueOnTheGatewayWhereItCan() async throws {
        let (thread, _, routing) = try await stopAndHold()
        defer { routing.cancel() }
        let held = try #require(thread.queue.first)
        #expect(thread.queue.map(\.text) == ["Then the logs"])
        #expect(thread.isHeldByStop(held))
        // On the gateway, not this device: nothing to keep across a relaunch.
        #expect(!thread.holdsQueue)
        #expect(thread.cacheEntry.heldMessages?.isEmpty ?? true)
        // Sent on its own it would go after the rest: Resume sends them all.
        #expect(!thread.canSendNow(held))
    }

    @Test func resumeAsksTheGatewayToLetThemGo() async throws {
        let (thread, gateway, routing) = try await stopAndHold()
        defer { routing.cancel() }
        thread.resumeQueue()
        #expect(!thread.queueHeldByStop)
        let resumed = try await gateway.answer(2, method: "prompt.resume_queue", result: [:])
        #expect(resumed["session_id"] == "local-chat")
        #expect(resumed["profile"] == "scout")
        #expect(thread.queue.map(\.text) == ["Then the logs"])
    }

    @Test func aNewMessageLetsThemGoAndWaitsBehindThem() async throws {
        let (thread, gateway, routing) = try await stopAndHold()
        defer { routing.cancel() }
        thread.send("And the errors")
        #expect(!thread.queueHeldByStop)
        let sent = try await gateway.answer(
            2, method: "prompt.submit", result: ["admission_id": "adm-new", "status": "queued"])
        #expect(sent["text"] == "And the errors")
        try await waitUntilOnMain { thread.queue.last?.isSending == false }
        // Queued behind the held one, not shown as sent ahead of it.
        #expect(thread.queue.map(\.text) == ["Then the logs", "And the errors"])
        #expect(!thread.state.items.contains { $0.content == .user("And the errors") })
    }

    @Test func anOlderGatewayGetsNoHoldQueue() async throws {
        let (thread, gateway, routing) = try await open(resume: running(held: nil))
        defer { routing.cancel() }
        thread.stop()
        // As before: the queued message is taken back and held here, then the reply stops.
        _ = try await gateway.answer(
            1, method: "prompt.cancel", result: ["status": "terminal", "outcome": "cancelled"])
        let interrupt = try await gateway.answer(2, method: "session.interrupt", result: [:])
        #expect(interrupt["hold_queue"] == nil)
        try await waitUntilOnMain { thread.holdsQueue }
        #expect(!thread.queueHeldByStop)
    }

    @Test func aStopThatFailsSaysSoAndOffersRetry() async throws {
        let (thread, gateway, routing) = try await open(resume: running(held: false))
        defer { routing.cancel() }
        thread.stop()
        _ = try await gateway.answer(1, method: "session.interrupt", error: (-32000, "timed out"))
        try await waitUntilOnMain { thread.stopFailure != nil }
        #expect(thread.state.isRunning)

        // Retry asks again, and the bar goes.
        thread.stop()
        #expect(thread.stopFailure == nil)
        let retried = try await gateway.answer(2, method: "session.interrupt", result: [:])
        #expect(retried["hold_queue"] == true)
        try deliver("message.complete", ["status": "interrupted"], seq: 10, to: gateway)
        try await waitUntilOnMain { !thread.state.isRunning }
        #expect(thread.stopFailure == nil)
    }

    #if DEBUG
        @Test func theDemoHasAChatStoppedWithTwoHeldMessages() throws {
            let model = AppModel.demo()
            let scout = model.thread(for: try #require(model.contacts.first { $0.id == "scout" }))
            #expect(!scout.state.isRunning)
            #expect(scout.state.items.last?.content == .notice("Stopped"))
            #expect(scout.queue.count == 2)
            #expect(scout.queueHeldByStop)

            // Your next message lets them go first, and waits behind them.
            scout.send("And skip agencies.")
            #expect(!scout.queueHeldByStop)
            #expect(scout.state.isRunning)
            #expect(scout.state.items.last?.content == .user(DemoHeldQueue.held[0]))
            #expect(scout.queue.map(\.text) == [DemoHeldQueue.held[1], "And skip agencies."])
        }
    #endif
}
