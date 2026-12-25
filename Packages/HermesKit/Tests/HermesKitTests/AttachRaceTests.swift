import Foundation
import Testing

@testable import HermesKit

/// A chat attaching mid-reply reads a snapshot, then the reply so far, before it knows its session.
/// A reply that ended in between left "Writing…" on screen until the chat was opened again: what a
/// notification's tap found, as the push goes out just before the turn ends.
@MainActor
struct AttachRaceTests {
    private func model(on gateway: ScriptedGateway) async throws -> AppModel {
        let model = AppModel(
            tokenStore: MemoryTokenStore(), http: ScriptedHTTP { _ in (200, "{}") },
            defaults: UserDefaults(suiteName: UUID().uuidString)!,
            cache: OfflineCache(directory: .temporaryDirectory.appending(path: UUID().uuidString)),
            makeSocket: { _ in FakeSocket() })
        let channel = JSONRPCChannel(socket: gateway.socket, heartbeatInterval: .noProbe, probeAfter: .noProbe)
        await channel.start()
        gateway.socket.deliver(
            #"{"jsonrpc":"2.0","method":"event","params":{"type":"gateway.ready","payload":{"session_authority":true}}}"#
        )
        _ = try await channel.waitUntilReady()
        model.channel = channel
        model.link = .online(.canonical)
        var contact = Contact(id: "scout", name: "Scout", details: AgentDetails(profile: "scout"))
        contact.chatID = "local-1"
        model.contacts = [contact]
        return model
    }

    private let running: JSONValue = [
        "session_id": "local-1", "running": true, "execution_generation": 3, "revision": 5,
        "subscription_id": "sub-1", "replay_epoch": "e1", "last_sequence": 10,
        "display_messages": [["role": "user", "text": "Clean up"]],
        "pending": [["admission_id": "a1", "status": "started", "input_id": "in-1", "text": "Clean up"]],
    ]

    private func event(_ type: String, seq: Int, _ payload: JSONValue) -> GatewayEvent {
        GatewayEvent(type: type, sessionID: "local-1", seq: seq, payload: payload)
    }

    @Test func aReplyThatEndsWhileTheChatAttachesEndsOnScreen() async throws {
        let gateway = ScriptedGateway()
        let model = try await model(on: gateway)
        model.openThread(for: model.contacts[0])
        let thread = try #require(model.threads["scout"])

        _ = try await gateway.answer(0, method: "session.resume", result: running)
        try await waitUntil { gateway.socket.sent.count > 1 }
        // While the reply so far is read: one frame the snapshot has, then the rest of the turn.
        model.route(event("message.delta", seq: 10, ["text": "Done"]))
        model.route(event("message.delta", seq: 11, ["text": "."]))
        model.route(event("message.complete", seq: 12, ["status": "complete"]))
        _ = try await gateway.answer(
            1, method: "session.events.since",
            result: [
                "replay_epoch": "e1", "truncated": false,
                "events": [
                    ["type": "message.start", "seq": 8, "admission_id": "a1", "payload": [:]],
                    ["type": "message.delta", "seq": 10, "admission_id": "a1", "payload": ["text": "Done"]],
                    // Read after the snapshot, so it's the live event's to show.
                    ["type": "message.delta", "seq": 11, "admission_id": "a1", "payload": ["text": "."]],
                ],
            ])
        try await waitUntilOnMain { thread.isAttached }

        #expect(!thread.state.isRunning)
        #expect(thread.state.items.last?.content == .assistant("Done."))
    }

    @Test func aReplyStillRunningKeepsWriting() async throws {
        let gateway = ScriptedGateway()
        let model = try await model(on: gateway)
        model.openThread(for: model.contacts[0])
        let thread = try #require(model.threads["scout"])

        _ = try await gateway.answer(0, method: "session.resume", result: running)
        _ = try await gateway.answer(
            1, method: "session.events.since",
            result: [
                "replay_epoch": "e1", "truncated": false,
                "events": [
                    ["type": "message.start", "seq": 8, "admission_id": "a1", "payload": [:]],
                    ["type": "message.delta", "seq": 9, "admission_id": "a1", "payload": ["text": "On it"]],
                ],
            ])
        try await waitUntilOnMain { thread.isAttached }

        #expect(thread.state.isRunning)
        #expect(thread.state.draft == "On it")
    }

    private func quiet(_ session: String) -> JSONValue {
        [
            "session_id": .string(session), "running": false, "execution_generation": 1, "revision": 1,
            "subscription_id": "sub-1", "replay_epoch": "e1", "last_sequence": 1,
            "display_messages": [],
        ]
    }

    /// A quiet snapshot is not running, so the canonical attach does not read `session.events.since`.
    private func finishOpening(_ gateway: ScriptedGateway, chatID: String, session: String) async throws {
        try await waitUntil {
            gateway.socket.sent.contains {
                $0["method"]?.stringValue == "session.resume"
                    && $0["params"]?["session_id"]?.stringValue == chatID
            }
        }
        let index = try #require(
            gateway.socket.sent.firstIndex {
                $0["method"]?.stringValue == "session.resume"
                    && $0["params"]?["session_id"]?.stringValue == chatID
            })
        _ = try await gateway.answer(index, method: "session.resume", result: quiet(session))
    }

    /// Early events are only for the opening under way. Once no chat is opening, they go.
    @Test func earlyEventsAreForgottenWhenNoChatIsOpening() async throws {
        let gateway = ScriptedGateway()
        let model = try await model(on: gateway)
        model.openThread(for: model.contacts[0])
        let thread = try #require(model.threads["scout"])
        for n in 0..<3 {
            model.route(
                GatewayEvent(type: "message.delta", sessionID: "stray-\(n)", seq: 1, payload: ["text": "x"]))
        }
        #expect(model.earlyEvents.count == 3)

        try await finishOpening(gateway, chatID: "local-1", session: "local-1")
        try await waitUntilOnMain { thread.isAttached && !thread.isOpening }
        #expect(model.earlyEvents.isEmpty)
    }

    /// While a chat is opening, every session's events stay, more than eight included, and the
    /// opening chat still gets its own: its live session is not on the roster yet.
    @Test func anOpeningKeepsEverySessionsEventsIncludingItsOwn() async throws {
        let gateway = ScriptedGateway()
        let model = try await model(on: gateway)
        model.contacts += (0..<8).map { n in
            var contact = Contact(id: "bot-\(n)", name: "Bot \(n)", details: AgentDetails(profile: "bot-\(n)"))
            contact.chatID = "chat-\(n)"
            return contact
        }
        model.openThread(for: model.contacts[0])
        let thread = try #require(model.threads["scout"])

        for n in 0..<8 {
            model.route(
                GatewayEvent(
                    type: "message.delta", sessionID: "chat-\(n)", seq: 1, payload: ["text": "x"]))
        }
        model.route(GatewayEvent(type: "message.delta", sessionID: "live-scout", seq: 10, payload: ["text": "Done"]))
        model.route(GatewayEvent(type: "message.delta", sessionID: "live-scout", seq: 11, payload: ["text": "."]))
        model.route(
            GatewayEvent(type: "message.complete", sessionID: "live-scout", seq: 12, payload: ["status": "complete"]))
        model.route(GatewayEvent(type: "message.delta", sessionID: "stray-extra", seq: 1, payload: ["text": "x"]))

        #expect(thread.isOpening)
        #expect(model.earlyEvents.count == 10)
        #expect(model.earlyEvents["live-scout"] != nil)
        #expect(model.earlyEvents["chat-0"] != nil)
        #expect(model.earlyEvents["stray-extra"] != nil)

        _ = try await gateway.answer(
            0, method: "session.resume",
            result: [
                "session_id": "live-scout", "running": true, "execution_generation": 3, "revision": 5,
                "subscription_id": "sub-1", "replay_epoch": "e1", "last_sequence": 10,
                "display_messages": [["role": "user", "text": "Clean up"]],
                "pending": [["admission_id": "a1", "status": "started", "input_id": "in-1", "text": "Clean up"]],
            ])
        _ = try await gateway.answer(
            1, method: "session.events.since",
            result: [
                "replay_epoch": "e1", "truncated": false,
                "events": [
                    ["type": "message.start", "seq": 8, "admission_id": "a1", "payload": [:]],
                    ["type": "message.delta", "seq": 10, "admission_id": "a1", "payload": ["text": "Done"]],
                    ["type": "message.delta", "seq": 11, "admission_id": "a1", "payload": ["text": "."]],
                ],
            ])
        try await waitUntilOnMain { thread.isAttached }
        #expect(!thread.state.isRunning)
        #expect(thread.state.items.last?.content == .assistant("Done."))
    }

    /// Two chats opening at once: the first finishing leaves the second's events.
    @Test func theFirstChatFinishingLeavesTheSecondsEarlyEvents() async throws {
        let gateway = ScriptedGateway()
        let model = try await model(on: gateway)
        var other = Contact(id: "forge", name: "Forge", details: AgentDetails(profile: "forge"))
        other.chatID = "local-2"
        model.contacts.append(other)
        model.openThread(for: model.contacts[0])
        model.openThread(for: model.contacts[1])
        let scout = try #require(model.threads["scout"])
        let forge = try #require(model.threads["forge"])
        #expect(scout.isOpening && forge.isOpening)

        model.route(GatewayEvent(type: "message.delta", sessionID: "live-scout", seq: 2, payload: ["text": "a"]))
        model.route(GatewayEvent(type: "message.delta", sessionID: "live-forge", seq: 2, payload: ["text": "b"]))
        model.route(GatewayEvent(type: "message.delta", sessionID: "stray-both", seq: 1, payload: ["text": "x"]))

        try await finishOpening(gateway, chatID: "local-1", session: "live-scout")
        try await waitUntilOnMain { scout.isAttached && !scout.isOpening }
        #expect(forge.isOpening)
        #expect(model.earlyEvents["live-forge"] != nil)

        try await finishOpening(gateway, chatID: "local-2", session: "live-forge")
        try await waitUntilOnMain { forge.isAttached && !forge.isOpening }
        #expect(model.earlyEvents.isEmpty)
    }
}
