import Foundation
import Synchronization
import Testing

@testable import HermesKit

/// Coming back on Hermes 1.0: the link's first call (`client.hello`) carries each open chat's
/// place and brings back what it missed, so the chat attaches without asking again. A gateway
/// that refuses it gets the calls it got before, on the same socket.
extension CatchUpTests {
    /// A gateway whose ready frame offers `client.hello`.
    private func connectOfferingHello() async throws -> (JSONRPCChannel, ScriptedGateway, GatewayReady) {
        let gateway = ScriptedGateway()
        let channel = JSONRPCChannel(socket: gateway.socket, heartbeatInterval: .noProbe, probeAfter: .noProbe)
        await channel.start()
        gateway.socket.deliver(
            #"{"jsonrpc":"2.0","method":"event","params":{"type":"gateway.ready","payload":{"#
                + #""session_authority":true,"replay_epoch":"e","resumed_handshake":true}}}"#)
        let ready = try await channel.waitUntilReady()
        return (channel, gateway, ready)
    }

    /// One chat's window in a hello answer, as `session.events.since` gives it.
    private func window(_ session: String, events: [JSONValue], epoch: JSONValue) -> JSONValue {
        [
            "session_id": .string(session), "events": .array(events), "truncated": false,
            "snapshot_required": false, "replay_epoch": epoch, "open_requests": .null, "error": .null,
        ]
    }

    /// The empty window Hermes answers for a chat it refused.
    private func refused(_ session: String, reason: String) -> JSONValue {
        [
            "session_id": .string(session), "events": [], "latest_seq": 0, "last_sequence": 0, "epoch": "",
            "replay_epoch": "", "truncated": false, "snapshot_required": false, "count": 0,
            "open_requests": .null, "error": .string(reason),
        ]
    }

    @Test func helloBringsBackWhatAChatMissedInTheFirstCall() async throws {
        let recording = try RecordedGatewayTests.Recording("canonical-chat-turn")
        let link = Link()
        let thread = ChatThread(contactID: "scout", channel: { link.channel })
        let (question, rest) = try await startTurnThenDrop(thread, link: link, recording: recording, cut: 3)
        let loads = thread.transcriptLoad
        let cursor = try #require(thread.replayCursor)
        let session = cursor.point.sessionID
        let epoch = try #require(rest.first?["replay_epoch"])

        let (channel, gateway, ready) = try await connectOfferingHello()
        #expect(ready.resumedHandshake)
        link.channel = channel
        let routing = route(channel, to: thread)
        defer { routing.cancel() }
        async let handshake = channel.handshake(ready, cursors: [cursor])
        let hello = try await gateway.answer(
            0, method: "client.hello",
            result: [
                "capabilities_result": ["server_requests": [], "client_activity": true], "skin_etag": "",
                "per_session_replay": [window(session, events: rest, epoch: epoch)], "open_requests": [],
            ])
        let capabilities = try await handshake
        #expect(capabilities["client_activity"] == true)
        #expect(hello["capabilities"]?["server_requests"] == true)
        #expect(hello["watermarks"]?[session]?.intValue == cursor.point.sequence)
        #expect(hello["session_epochs"]?[session] == epoch)
        #expect(hello["session_profiles"]?[session] == "scout")

        thread.open(knownID: "local-chat", dialect: .canonical)
        let last = try #require(rest.last?["seq"]?.intValue)
        let resumed = try await gateway.answer(
            1, method: "session.resume", result: resumedWithoutMessages(recording, last: last))
        #expect(resumed["omit_messages"] == true)
        try await waitUntilOnMain { thread.isAttached }

        #expect(thread.state.items.map(\.content) == [.user(question), .assistant("ECHO: \(question)")])
        #expect(!thread.state.isRunning)
        #expect(thread.transcriptLoad == loads)
        #expect(!gateway.socket.sent.contains { $0["method"] == "session.events.since" })
    }

    @Test func aGatewayThatRefusesHelloGetsTheOldCallsOnTheSameSocket() async throws {
        let recording = try RecordedGatewayTests.Recording("canonical-chat-turn")
        let link = Link()
        let thread = ChatThread(contactID: "scout", channel: { link.channel })
        let (question, rest) = try await startTurnThenDrop(thread, link: link, recording: recording, cut: 3)
        let cursor = try #require(thread.replayCursor)
        let epoch = try #require(rest.first?["replay_epoch"])

        let (channel, gateway, ready) = try await connectOfferingHello()
        link.channel = channel
        let routing = route(channel, to: thread)
        defer { routing.cancel() }
        async let handshake = channel.handshake(ready, cursors: [cursor])
        _ = try await gateway.answer(0, method: "client.hello", error: (-32601, "unknown method: client.hello"))
        let asked = try await gateway.answer(1, method: "client.capabilities", result: ["server_requests": []])
        #expect(asked["server_requests"] == true)
        _ = try await handshake
        #expect(await channel.isOpen)

        thread.open(knownID: "local-chat", dialect: .canonical)
        let since = try await gateway.answer(
            2, method: "session.events.since",
            result: [
                "events": .array(rest), "truncated": false, "snapshot_required": false, "replay_epoch": epoch,
            ])
        #expect(since["last_sequence"]?.intValue == cursor.point.sequence)
        let last = try #require(rest.last?["seq"]?.intValue)
        _ = try await gateway.answer(3, method: "session.resume", result: resumedWithoutMessages(recording, last: last))
        try await waitUntilOnMain { thread.isAttached }
        #expect(thread.state.items.map(\.content) == [.user(question), .assistant("ECHO: \(question)")])
    }

    /// `not_found`: the session is gone, so the chat loads in full. Any other refusal keeps the
    /// chat's place, and it asks for what it missed itself, as without the hello.
    @Test(arguments: ["not_found", "permission_denied"])
    func aChatTheHelloRefusedOpensAsBefore(reason: String) async throws {
        let recording = try RecordedGatewayTests.Recording("canonical-chat-turn")
        let link = Link()
        let thread = ChatThread(contactID: "scout", channel: { link.channel })
        _ = try await startTurnThenDrop(thread, link: link, recording: recording, cut: 3)
        let cursor = try #require(thread.replayCursor)

        let (channel, gateway, ready) = try await connectOfferingHello()
        link.channel = channel
        async let handshake = channel.handshake(ready, cursors: [cursor])
        _ = try await gateway.answer(
            0, method: "client.hello",
            result: [
                "capabilities_result": ["server_requests": []],
                "per_session_replay": [refused(cursor.point.sessionID, reason: reason)], "open_requests": [],
            ])
        _ = try await handshake

        thread.open(knownID: "local-chat", dialect: .canonical)
        if reason == "not_found" {
            let resumed = try await gateway.answer(
                1, method: "session.resume", result: recording.result(of: "session.resume"))
            #expect(resumed["omit_messages"] == nil)
        } else {
            let since = try await gateway.answer(
                1, method: "session.events.since",
                result: ["events": [], "truncated": true, "snapshot_required": true])
            #expect(since["last_sequence"]?.intValue == cursor.point.sequence)
            _ = try await gateway.answer(2, method: "session.resume", result: recording.result(of: "session.resume"))
        }
        try await waitUntilOnMain { thread.isAttached }
    }

    /// The hello lists a waiting request, and so does the chat's attach after it: the chat shows
    /// it once, from the attach, as it did before the hello.
    @Test func aWaitingRequestReachesTheChatOnce() async throws {
        let recording = try RecordedGatewayTests.Recording("canonical-chat-turn")
        let link = Link()
        let thread = ChatThread(contactID: "scout", channel: { link.channel })
        _ = try await startTurnThenDrop(thread, link: link, recording: recording, cut: 3)
        let cursor = try #require(thread.replayCursor)
        let session = cursor.point.sessionID
        let rest = try frames(recording).dropFirst(3)
        let epoch = try #require(rest.first?["replay_epoch"])
        let secret: JSONValue = [
            "id": "srq-1", "method": "secret", "params": ["session_id": .string(session), "env_var": "API_KEY"],
        ]

        let (channel, gateway, ready) = try await connectOfferingHello()
        link.channel = channel
        let delivered = Task {
            var count = 0
            for await _ in channel.requests { count += 1 }
            return count
        }
        async let handshake = channel.handshake(ready, cursors: [cursor])
        _ = try await gateway.answer(
            0, method: "client.hello",
            result: [
                "capabilities_result": ["server_requests": []],
                "per_session_replay": [window(session, events: Array(rest), epoch: epoch)],
                "open_requests": [secret],
            ])
        _ = try await handshake

        thread.open(knownID: "local-chat", dialect: .canonical)
        let last = try #require(rest.last?["seq"]?.intValue)
        guard case .object(var resumed) = try resumedWithoutMessages(recording, last: last) else {
            Issue.record("The recorded attach isn't an object")
            return
        }
        resumed["open_requests"] = [secret]
        _ = try await gateway.answer(1, method: "session.resume", result: .object(resumed))
        try await waitUntilOnMain { thread.isAttached }

        #expect(thread.secrets.count == 1)
        await channel.close()
        #expect(await delivered.value == 0)
    }
}

/// What a `sessions.changed` makes the app read again.
struct SessionsChangeTests {
    private let bots = [
        Contact(id: "scout", name: "Scout", chatID: "stored-1"),
        Contact(id: "ops", name: "Ops", chatID: "stored-2"),
    ]

    private func change(_ changes: JSONValue) -> SessionsChange.Reads? {
        SessionsChange(["profiles": [], "changes": changes]).reads(bots: bots)
    }

    @Test func anEmptyChangeOrAFullRefreshReadsEverything() {
        #expect(SessionsChange([:]).reads(bots: bots) == nil)
        #expect(SessionsChange(["full_refresh": true, "changes": []]).reads(bots: bots) == nil)
        let full: JSONValue = [
            "full_refresh": true, "changes": [["profile": "scout", "seq": 1, "full_refresh": true]],
        ]
        #expect(SessionsChange(full).reads(bots: bots) == nil)
    }

    @Test func aChangedBotChatReadsThatChatAndTheRoster() {
        let reads = change([["profile": "scout", "seq": 4, "session_ids": ["stored-1"]]])
        #expect(reads == SessionsChange.Reads(chats: ["scout"], roster: true, inbox: false))
    }

    @Test func anotherChatOfABotReadsOnlyTheInbox() {
        let reads = change([["profile": "ops", "seq": 2, "session_ids": ["cron-7"]]])
        #expect(reads == SessionsChange.Reads(chats: [], roster: false, inbox: true, inboxProfiles: ["ops"]))
    }

    @Test func chatsMadeOrDeletedReadEverythingForThatBot() {
        let made = change([["profile": "ops", "seq": 3, "session_ids": ["cron-8"], "tree_changed": true]])
        #expect(made == SessionsChange.Reads(chats: ["ops"], roster: true, inbox: true, inboxProfiles: ["ops"]))
        let deleted = change([["profile": "scout", "seq": 5, "deleted_ids": ["stored-1"], "tree_changed": true]])
        #expect(deleted == SessionsChange.Reads(chats: ["scout"], roster: true, inbox: true, inboxProfiles: ["scout"]))
        // One profile in full, another named: the named one still reads only its chat.
        let mixed = change([
            ["profile": "ops", "seq": 6, "full_refresh": true, "tree_changed": true],
            ["profile": "scout", "seq": 7, "session_ids": ["stored-1"]],
        ])
        #expect(
            mixed == SessionsChange.Reads(chats: ["ops", "scout"], roster: true, inbox: true, inboxProfiles: ["ops"]))
    }

    @Test func aBotThisAppDoesNotKnowReadsTheRoster() {
        let reads = change([["profile": "new-bot", "seq": 1, "session_ids": ["s-1"]]])
        #expect(reads == SessionsChange.Reads(chats: [], roster: true, inbox: true, inboxProfiles: ["new-bot"]))
    }
}
