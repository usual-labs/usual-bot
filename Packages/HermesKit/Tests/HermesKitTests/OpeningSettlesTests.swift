import Foundation
import Testing

@testable import HermesKit

/// iPhone: a chat you left while its reply ran, opened again from a notification. Its saved copy
/// holds the running turn and a Bot message you haven't read. The opening is decided by the first
/// load that settles, whichever it is: a catch-up that ends, the full load after one that couldn't,
/// or a plain attach. Only that load spends the read time the chat had as it came on screen.
@MainActor
struct OpeningSettlesTests {
    private let readUpTo = Date(timeIntervalSince1970: 1_000)
    private let session = "local-3e3ff9aa4fe679c1bf76383e69bfb5e2167afb945aa30e15f05406cc8f55ad14"
    private let epoch = "b459afddb3a09621ee29b78b3968e566"
    private let seen = 5

    /// The saved copy as the phone left it: your question, read; then the Bot's short line, which
    /// came after you left; the reply still running.
    private var saved: CachedThread {
        CachedThread(
            state: ThreadState(
                history: [
                    HistoryMessage(role: "user", text: "Question", timestamp: 950),
                    HistoryMessage(role: "assistant", text: "Looking now", timestamp: 1_100),
                ], running: true),
            lastViewed: readUpTo, unreadCount: 0)
    }

    /// A chat this process had attached before the link went (`detach`), so it can catch up.
    private func thread(_ link: CatchUpTests.Link, attachedBefore: Bool = true) -> ChatThread {
        let thread = ChatThread(contactID: "scout", cached: saved, channel: { link.channel })
        thread.placesLineAfterLoad = true
        if attachedBefore {
            thread.lastSessionID = session
            thread.seqEpoch = epoch
            thread.seqKnown = true
            thread.lastSeq = seen
            // Let go after you'd read it, before the short line came.
            thread.detachedAt = Date(timeIntervalSince1970: 1_050)
        }
        return thread
    }

    /// The gateway's snapshot: the reply done and stored, at the gateway's own time.
    private func resumed(_ recording: RecordedGatewayTests.Recording, omitted: Bool) throws -> JSONValue {
        guard case .object(var result) = try recording.result(of: "session.resume") else { return .null }
        result["running"] = false
        result["last_sequence"] = .number(Double(seen + 1))
        result["display_messages"] =
            omitted
            ? []
            : [
                ["role": "user", "text": "Question", "timestamp": 950],
                ["role": "assistant", "text": "Done", "timestamp": 1_300],
            ]
        if omitted { result["messages_omitted"] = true }
        return .object(result)
    }

    private func replay(_ events: [JSONValue]) -> JSONValue {
        ["events": .array(events), "truncated": false, "snapshot_required": false, "replay_epoch": .string(epoch)]
    }

    private var completion: JSONValue {
        [
            "type": "message.complete", "session_id": .string(session), "seq": .number(Double(seen + 1)),
            "replay_epoch": .string(epoch), "payload": ["text": "Done", "status": "complete"],
        ]
    }

    private func lineItem(_ thread: ChatThread) -> TranscriptItem.Content? {
        thread.newLine?.itemID(in: thread.state.items).flatMap { id in
            thread.state.items.first { $0.id == id }?.content
        }
    }

    /// The catch-up replays the reply's end: the line goes above the short line you missed.
    @Test func aCatchUpThatCompletesOpensAtTheFirstNew() async throws {
        let recording = try RecordedGatewayTests.Recording("canonical-chat-turn")
        let link = CatchUpTests.Link()
        let thread = thread(link)
        thread.isVisible = true
        #expect(thread.newLine == nil)

        let (channel, gateway) = try await CatchUpTests().connect(recording)
        link.channel = channel
        thread.open(knownID: "local-chat", dialect: .canonical)
        _ = try await gateway.answer(0, method: "session.events.since", result: replay([completion]))
        _ = try await gateway.answer(1, method: "session.resume", result: resumed(recording, omitted: true))
        try await waitUntilOnMain { thread.isAttached }

        #expect(!thread.state.isRunning)
        #expect(lineItem(thread) == .assistant("Looking now"))
        #expect(thread.lineLoads == 1)
    }

    /// The catch-up leaves the turn running though the gateway says it ended: the chat loads in
    /// full, and that load, not the undone catch-up, opens it.
    @Test func aCatchUpStillRunningLeavesTheOpeningToTheFullLoad() async throws {
        let recording = try RecordedGatewayTests.Recording("canonical-chat-turn")
        let link = CatchUpTests.Link()
        let thread = thread(link)
        thread.isVisible = true

        let (channel, gateway) = try await CatchUpTests().connect(recording)
        link.channel = channel
        thread.open(knownID: "local-chat", dialect: .canonical)
        _ = try await gateway.answer(0, method: "session.events.since", result: replay([]))
        _ = try await gateway.answer(1, method: "session.resume", result: resumed(recording, omitted: true))
        try await waitUntilOnMain { !thread.isOpening && !thread.isAttached }
        // Undone: it opened nothing.
        #expect(thread.lineLoads == 0)
        #expect(thread.readBeforeLoad == readUpTo)

        let loads = thread.transcriptLoad
        thread.open(knownID: "local-chat", dialect: .canonical)
        let full = try await gateway.answer(2, method: "session.resume", result: resumed(recording, omitted: false))
        #expect(full["omit_messages"] == nil)
        try await waitUntilOnMain { thread.isAttached }

        #expect(thread.transcriptLoad == loads + 1)
        #expect(lineItem(thread) == .assistant("Done"))
        #expect(thread.lineLoads == 1)
        #expect(thread.readBeforeLoad == nil)
    }

    /// The gateway can't replay what was missed: the full load opens it.
    @Test func aRefusedCatchUpOpensFromTheFullLoad() async throws {
        let recording = try RecordedGatewayTests.Recording("canonical-chat-turn")
        let link = CatchUpTests.Link()
        let thread = thread(link)
        thread.isVisible = true

        let (channel, gateway) = try await CatchUpTests().connect(recording)
        link.channel = channel
        thread.open(knownID: "local-chat", dialect: .canonical)
        _ = try await gateway.answer(
            0, method: "session.events.since", result: ["events": [], "truncated": true, "snapshot_required": true])
        _ = try await gateway.answer(1, method: "session.resume", result: resumed(recording, omitted: false))
        try await waitUntilOnMain { thread.isAttached }

        #expect(lineItem(thread) == .assistant("Done"))
        #expect(thread.lineLoads == 1)
    }

    /// A cold launch: the saved copy alone, no session from before in this process, so the chat
    /// attaches in full.
    @Test func aColdAttachOpensAtTheFirstNew() async throws {
        let recording = try RecordedGatewayTests.Recording("canonical-chat-turn")
        let link = CatchUpTests.Link()
        let thread = thread(link, attachedBefore: false)
        thread.isVisible = true

        let (channel, gateway) = try await CatchUpTests().connect(recording)
        link.channel = channel
        thread.open(knownID: "local-chat", dialect: .canonical)
        _ = try await gateway.answer(0, method: "session.resume", result: resumed(recording, omitted: false))
        try await waitUntilOnMain { thread.isAttached }

        #expect(lineItem(thread) == .assistant("Done"))
        #expect(thread.lineLoads == 1)
    }

    /// A load that times out isn't the one that opens the chat: the next one, when it lands, is.
    @Test func aFailedLoadKeepsTheOpeningForTheNext() async throws {
        let recording = try RecordedGatewayTests.Recording("canonical-chat-turn")
        let link = CatchUpTests.Link()
        let thread = thread(link, attachedBefore: false)
        thread.isVisible = true

        let (channel, gateway) = try await CatchUpTests().connect(recording)
        link.channel = channel
        thread.open(knownID: "local-chat", dialect: .canonical)
        _ = try await gateway.answer(0, method: "session.resume", error: (4001, "no such session"))
        try await waitUntilOnMain { !thread.isOpening }
        #expect(thread.readBeforeLoad == readUpTo)

        thread.open(knownID: "local-chat", dialect: .canonical)
        _ = try await gateway.answer(1, method: "session.resume", result: resumed(recording, omitted: false))
        try await waitUntilOnMain { thread.isAttached }
        #expect(lineItem(thread) == .assistant("Done"))
        #expect(thread.lineLoads == 1)
    }

    /// Read on another device after the link went: the replayed rows carry no time of their own
    /// (they're dated as they arrive), so they can't be told apart from what was read there. The
    /// chat loads in full and decides on the gateway's times.
    @Test func aReadElsewhereSinceTheDropDecidesOnTheGatewaysTimes() async throws {
        let recording = try RecordedGatewayTests.Recording("canonical-chat-turn")
        let link = CatchUpTests.Link()
        let thread = thread(link)
        thread.detachedAt = Date(timeIntervalSince1970: 1_350)
        // Read there after the reply ended, after this phone let go.
        thread.adoptRead(at: Date(timeIntervalSince1970: 1_400))
        thread.isVisible = true

        let (channel, gateway) = try await CatchUpTests().connect(recording)
        link.channel = channel
        thread.open(knownID: "local-chat", dialect: .canonical)
        _ = try await gateway.answer(0, method: "session.events.since", result: replay([completion]))
        _ = try await gateway.answer(1, method: "session.resume", result: resumed(recording, omitted: true))
        try await waitUntilOnMain { !thread.isOpening && !thread.isAttached }
        #expect(thread.lineLoads == 0)

        thread.open(knownID: "local-chat", dialect: .canonical)
        _ = try await gateway.answer(2, method: "session.resume", result: resumed(recording, omitted: false))
        try await waitUntilOnMain { thread.isAttached }
        #expect(thread.newLine == nil)
        #expect(thread.lineLoads == 0)
    }
}
