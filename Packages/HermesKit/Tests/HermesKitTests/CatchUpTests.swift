import Foundation
import Synchronization
import Testing

@testable import HermesKit

/// A chat back from a dropped link, on the gateway's own listener: it takes in what it missed
/// instead of the whole transcript, keeps what it shows when the gateway is slow, and loads in
/// full when the gateway no longer has what it missed.
@MainActor
struct CatchUpTests {
    /// The socket the chat uses now, swapped as the link drops and comes back.
    final class Link {
        var channel: JSONRPCChannel?
    }

    func connect(_ recording: RecordedGatewayTests.Recording) async throws -> (JSONRPCChannel, ScriptedGateway) {
        let gateway = ScriptedGateway()
        let channel = JSONRPCChannel(socket: gateway.socket, heartbeatInterval: .noProbe, probeAfter: .noProbe)
        await channel.start()
        try gateway.socket.deliver(try #require(recording.ready))
        _ = try await channel.waitUntilReady()
        return (channel, gateway)
    }

    func route(_ channel: JSONRPCChannel, to thread: ChatThread) -> Task<Void, Never> {
        let events = channel.events
        return Task { @MainActor in for await event in events { thread.apply(event) } }
    }

    /// The chat turn's numbered frames, each as the event `params` a replay or the socket carries.
    func frames(_ recording: RecordedGatewayTests.Recording) throws -> [JSONValue] {
        try recording.events(after: "prompt.submit").compactMap(\.["params"]).filter { $0["seq"] != nil }
    }

    /// Attaches `thread` on a first socket, sends the recorded message, takes the reply's frames up
    /// to `cut`, then drops the link. Returns the question and the frames not taken.
    func startTurnThenDrop(
        _ thread: ChatThread, link: Link, recording: RecordedGatewayTests.Recording, cut: Int
    ) async throws -> (question: String, rest: [JSONValue]) {
        let (channel, gateway) = try await connect(recording)
        link.channel = channel
        let routing = route(channel, to: thread)
        defer { routing.cancel() }
        thread.open(knownID: "local-chat", dialect: .canonical)
        _ = try await gateway.answer(0, method: "session.resume", result: recording.result(of: "session.resume"))
        try await waitUntilOnMain { thread.isAttached }
        let question = try #require(recording.params(of: "prompt.submit")["text"]?.stringValue)
        thread.send(question)
        _ = try await gateway.answer(1, method: "prompt.submit", result: recording.result(of: "prompt.submit"))
        let all = try frames(recording)
        for frame in all.prefix(cut) {
            try gateway.socket.deliver(["jsonrpc": "2.0", "method": "event", "params": frame])
        }
        let seen = try #require(all[cut - 1]["seq"]?.intValue)
        try await waitUntilOnMain { thread.lastSeq == seen }
        thread.detach()
        await channel.close()
        return (question, Array(all.dropFirst(cut)))
    }

    /// The recorded attach as the gateway answers one without the transcript, at `last`.
    func resumedWithoutMessages(_ recording: RecordedGatewayTests.Recording, last: Int) throws -> JSONValue {
        guard case .object(var result) = try recording.result(of: "session.resume") else { return .null }
        result["messages"] = []
        result["display_messages"] = []
        result["messages_omitted"] = true
        result["last_sequence"] = .number(Double(last))
        return .object(result)
    }

    @Test func aChatBackFromAShortDropTakesInOnlyWhatItMissed() async throws {
        let recording = try RecordedGatewayTests.Recording("canonical-chat-turn")
        let link = Link()
        let thread = ChatThread(contactID: "scout", channel: { link.channel })
        let (question, rest) = try await startTurnThenDrop(thread, link: link, recording: recording, cut: 3)
        #expect(thread.state.isRunning)
        let loads = thread.transcriptLoad
        let seen = thread.lastSeq
        let epoch = try #require(rest.first?["replay_epoch"])

        let (channel, gateway) = try await connect(recording)
        link.channel = channel
        let routing = route(channel, to: thread)
        defer { routing.cancel() }
        thread.open(knownID: "local-chat", dialect: .canonical)
        let asked = try await gateway.answer(
            0, method: "session.events.since",
            result: [
                "events": .array(rest), "truncated": false, "snapshot_required": false, "replay_epoch": epoch,
            ])
        #expect(asked["last_sequence"]?.intValue == seen)
        #expect(asked["replay_epoch"] == epoch)
        #expect(asked["profile"] == "scout")
        let last = try #require(rest.last?["seq"]?.intValue)
        let resumed = try await gateway.answer(
            1, method: "session.resume", result: resumedWithoutMessages(recording, last: last))
        #expect(resumed["omit_messages"] == true)
        try await waitUntilOnMain { thread.isAttached }

        #expect(thread.state.items.map(\.content) == [.user(question), .assistant("ECHO: \(question)")])
        #expect(!thread.state.isRunning)
        // The transcript on screen stayed: nothing reloaded under you.
        #expect(thread.transcriptLoad == loads)
        #expect(gateway.socket.sent.filter { $0["method"] == "session.resume" }.count == 1)
    }

    @Test func anIdleChatCatchesUpFromItsSnapshot() async throws {
        let recording = try RecordedGatewayTests.Recording("canonical-chat-turn")
        let link = Link()
        let thread = ChatThread(contactID: "scout", channel: { link.channel })
        let (first, firstGateway) = try await connect(recording)
        link.channel = first
        thread.open(knownID: "local-chat", dialect: .canonical)
        // A chat nothing happened in since the gateway started: its snapshot is at 0.
        let snapshot = try recording.result(of: "session.resume")
        #expect(snapshot["last_sequence"]?.intValue == 0)
        _ = try await firstGateway.answer(0, method: "session.resume", result: snapshot)
        try await waitUntilOnMain { thread.isAttached }
        thread.detach()
        await first.close()
        let loads = thread.transcriptLoad

        let (channel, gateway) = try await connect(recording)
        link.channel = channel
        thread.open(knownID: "local-chat", dialect: .canonical)
        let epoch = try #require(snapshot["replay_epoch"])
        let asked = try await gateway.answer(
            0, method: "session.events.since",
            result: ["events": [], "truncated": false, "snapshot_required": false, "replay_epoch": epoch])
        #expect(asked["last_sequence"]?.intValue == 0)
        let resumed = try await gateway.answer(
            1, method: "session.resume", result: resumedWithoutMessages(recording, last: 0))
        #expect(resumed["omit_messages"] == true)
        try await waitUntilOnMain { thread.isAttached }
        #expect(thread.transcriptLoad == loads)
    }

    /// The socket drops while a reply streams; the chat held `H`. On the full load the replay is
    /// a tail that starts after `H` ends (a gap). Live deltas follow, then `message.complete` with
    /// the whole text. The finished message is that text, once.
    @Test func aFullReloadAfterAGapDoesNotLeaveAHoleInTheReply() async throws {
        let recording = try RecordedGatewayTests.Recording("canonical-chat-turn")
        let link = Link()
        let thread = ChatThread(contactID: "scout", channel: { link.channel })
        // Frames with a sequence up through the second text delta: the chat holds `ECHO: `.
        let (question, _) = try await startTurnThenDrop(thread, link: link, recording: recording, cut: 8)
        #expect(thread.state.draft == "ECHO: ")

        let (channel, gateway) = try await connect(recording)
        link.channel = channel
        let routing = route(channel, to: thread)
        defer { routing.cancel() }
        thread.open(knownID: "local-chat", dialect: .canonical)
        _ = try await gateway.answer(
            0, method: "session.events.since", result: ["events": [], "truncated": true, "snapshot_required": true])
        let snapshot = try runningSnapshot(recording, question: question, last: 20)
        _ = try await gateway.answer(1, method: "session.resume", result: snapshot)
        _ = try await gateway.answer(
            2, method: "session.events.since",
            result: [
                "replay_epoch": snapshot["replay_epoch"] ?? .null, "truncated": false,
                "events": [
                    [
                        "type": "message.delta", "seq": 19, "admission_id": .string(admissionID),
                        "payload": ["text": "and then"],
                    ]
                ],
            ])
        try await waitUntilOnMain { thread.isAttached }
        let session = try #require(snapshot["session_id"]?.stringValue)
        try gateway.socket.deliver(live("message.delta", session: session, seq: 21, text: " xx"))
        try gateway.socket.deliver(live("message.delta", session: session, seq: 22, text: " yy"))
        try gateway.socket.deliver(
            live(
                "message.complete", session: session, seq: 23,
                payload: ["text": "ECHO: hello there and then xx yy", "status": "complete"]))
        try await waitUntilOnMain { !thread.state.isRunning }

        #expect(thread.state.items.map(\.content) == [.user(question), .assistant("ECHO: hello there and then xx yy")])
    }

    private let admissionID = "320f7813ecceba79aeb71b5ba0b636c2"

    private func runningSnapshot(
        _ recording: RecordedGatewayTests.Recording, question: String, last: Int
    ) throws -> JSONValue {
        guard case .object(var result) = try recording.result(of: "session.resume") else { return .null }
        result["running"] = true
        result["last_sequence"] = .number(Double(last))
        result["display_messages"] = [
            [
                "role": "user", "text": .string(question), "row_id": 1,
                "display_metadata": ["submission_id": "6ca202c8-b94a-404b-8aa2-f53d104d4cde"],
            ]
        ]
        result["pending"] = [
            [
                "admission_id": .string(admissionID), "status": "started",
                "input_id": "6ca202c8-b94a-404b-8aa2-f53d104d4cde", "text": .string(question),
            ]
        ]
        return .object(result)
    }

    private func live(_ type: String, session: String, seq: Int, text: String) -> JSONValue {
        live(type, session: session, seq: seq, payload: ["text": .string(text)])
    }

    private func live(_ type: String, session: String, seq: Int, payload: JSONValue) -> JSONValue {
        [
            "jsonrpc": "2.0", "method": "event",
            "params": [
                "type": .string(type), "session_id": .string(session), "seq": .number(Double(seq)),
                "admission_id": .string(admissionID), "payload": payload,
            ],
        ]
    }

    @Test func aChatTheGatewayLostTrackOfLoadsInFull() async throws {
        let recording = try RecordedGatewayTests.Recording("canonical-chat-turn")
        let link = Link()
        let thread = ChatThread(contactID: "scout", channel: { link.channel })
        _ = try await startTurnThenDrop(thread, link: link, recording: recording, cut: 3)

        let (channel, gateway) = try await connect(recording)
        link.channel = channel
        thread.open(knownID: "local-chat", dialect: .canonical)
        _ = try await gateway.answer(
            0, method: "session.events.since", result: ["events": [], "truncated": true, "snapshot_required": true])
        let resumed = try await gateway.answer(
            1, method: "session.resume", result: recording.result(of: "session.resume"))
        #expect(resumed["omit_messages"] == nil)
        try await waitUntilOnMain { thread.isAttached }
    }

    @Test func aChatThatLosesTheLinkWhileOpeningKeepsWhatItShows() async throws {
        let recording = try RecordedGatewayTests.Recording("canonical-chat-turn")
        let link = Link()
        let thread = ChatThread(contactID: "scout", channel: { link.channel })
        let (question, _) = try await startTurnThenDrop(thread, link: link, recording: recording, cut: 3)

        let (channel, gateway) = try await connect(recording)
        link.channel = channel
        thread.open(knownID: "local-chat", dialect: .canonical)
        try await waitUntil { gateway.socket.sent.count == 1 }
        gateway.socket.close()
        try await waitUntilOnMain { !thread.isOpening }

        #expect(thread.phase == .ready)
        #expect(thread.state.items.first?.content == .user(question))
    }

    @Test func aChatStillLoadingKeepsLoadingWhenTheLinkGoes() async throws {
        let recording = try RecordedGatewayTests.Recording("canonical-chat-turn")
        let (channel, gateway) = try await connect(recording)
        let thread = ChatThread(contactID: "scout", channel: { channel })
        thread.open(knownID: "local-chat", dialect: .canonical)
        try await waitUntil { gateway.socket.sent.count == 1 }
        gateway.socket.close()
        try await waitUntilOnMain { !thread.isOpening }

        #expect(thread.phase == .loading)
        #expect(thread.loadingSince != nil)
    }
}
