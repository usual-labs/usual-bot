import Foundation
import Testing

@testable import HermesKit

/// A chat that comes on screen before its replies have loaded: from a notification tapped before
/// the app was woken for it, a cold launch, or a stale saved copy. Its first load places the NEW
/// line from the read time it had as it came on screen, as Telegram and Matrix open a chat at the
/// first message after "read up to here", whatever the way in.
@MainActor
struct LineAfterLoadTests {
    private let readUpTo = Date(timeIntervalSince1970: 1_000)

    /// The saved copy: what was there when the chat was last read.
    private var saved: CachedThread {
        CachedThread(
            state: ThreadState(
                history: [
                    HistoryMessage(role: "assistant", text: "Old", timestamp: 900),
                    HistoryMessage(role: "user", text: "Question", timestamp: 950),
                ], running: false),
            lastViewed: readUpTo, unreadCount: 0)
    }

    /// The gateway's copy, with what came after the read time: `newer` replies.
    private func resumed(newer: Int) -> JSONValue {
        let replies: [JSONValue] = (0..<newer).map {
            ["role": "assistant", "text": .string("New \($0 + 1)"), "timestamp": .number(Double(1_200 + $0 * 100))]
        }
        return [
            "session_id": "live-1", "running": false,
            "messages": .array(
                [
                    ["role": "assistant", "text": "Old", "timestamp": 900],
                    ["role": "user", "text": "Question", "timestamp": 950],
                ] + replies),
        ]
    }

    /// Opens `thread` on a scripted gateway that answers with `result`, and waits for the attach.
    private func load(_ thread: ChatThread, on gateway: ScriptedGateway, _ result: JSONValue) async throws {
        thread.open(knownID: "stored-1", dialect: .legacy)
        _ = try await gateway.answer(0, method: "session.resume", result: result)
        try await waitUntilOnMain { thread.isAttached }
    }

    private func thread(_ gateway: ScriptedGateway) async -> ChatThread {
        let channel = JSONRPCChannel(socket: gateway.socket, heartbeatInterval: .noProbe, probeAfter: .noProbe)
        await channel.start()
        let thread = ChatThread(contactID: "scribe", cached: saved, channel: { channel })
        thread.placesLineAfterLoad = true
        return thread
    }

    private func lineItem(_ thread: ChatThread) -> TranscriptItem.Content? {
        thread.newLine?.itemID(in: thread.state.items).flatMap { id in
            thread.state.items.first { $0.id == id }?.content
        }
    }

    @Test func aStaleCopyOnScreenGetsItsLineFromTheLoad() async throws {
        let gateway = ScriptedGateway()
        let thread = await thread(gateway)
        thread.isVisible = true
        // Nothing new in the saved copy: no line, and coming on screen read it.
        #expect(thread.newLine == nil)
        #expect(thread.unreadCount == 0)

        try await load(thread, on: gateway, resumed(newer: 2))
        #expect(lineItem(thread) == .assistant("New 1"))
        #expect(thread.openingLine == thread.newLine)
        #expect(thread.lineLoads == 1)
        #expect(thread.unreadCount == 0)
    }

    /// The count was right as it came on screen (the app was woken for the reply): the line is
    /// placed then, and the load keeps it, which tells iPhone to stay at it rather than go to the end.
    @Test func aLineThereBeforeTheLoadStaysAndCounts() async throws {
        let gateway = ScriptedGateway()
        let thread = await thread(gateway)
        thread.unreadCount = 1
        thread.state = ThreadState(
            history: [
                HistoryMessage(role: "assistant", text: "Old", timestamp: 900),
                HistoryMessage(role: "user", text: "Question", timestamp: 950),
                HistoryMessage(role: "assistant", text: "New 1", timestamp: 1_200),
            ], running: false)
        thread.isVisible = true
        #expect(lineItem(thread) == .assistant("New 1"))

        try await load(thread, on: gateway, resumed(newer: 2))
        #expect(lineItem(thread) == .assistant("New 1"))
        #expect(thread.lineLoads == 1)
    }

    /// No read time on this device (it never saw the chat): the line the unread count placed stays
    /// through the load, which counts as the opening's.
    @Test func noReadTimeKeepsTheLine() async throws {
        let gateway = ScriptedGateway()
        let thread = await thread(gateway)
        thread.lastViewed = nil
        thread.unreadCount = 1
        thread.isVisible = true
        #expect(lineItem(thread) == .assistant("Old"))

        try await load(thread, on: gateway, resumed(newer: 0))
        #expect(lineItem(thread) == .assistant("Old"))
        #expect(thread.lineLoads == 1)
    }

    /// Attached as it comes on screen: no load is coming to open it, so a much later one can't.
    @Test func anAttachedChatKeepsNoReadTime() async throws {
        let gateway = ScriptedGateway()
        let thread = await thread(gateway)
        try await load(thread, on: gateway, resumed(newer: 0))
        thread.isVisible = true
        #expect(thread.readBeforeLoad == nil)
    }

    /// Back from away with nothing new, the line kept from before isn't the load's: the chat stays
    /// where you left it.
    @Test func backWithNothingNewIsNoLineLoad() async throws {
        let gateway = ScriptedGateway()
        let thread = await thread(gateway)
        thread.isVisible = true
        try await load(thread, on: gateway, resumed(newer: 1))
        #expect(thread.lineLoads == 1)

        thread.isVisible = false
        thread.detach()
        thread.isVisible = true
        thread.open(knownID: "stored-1", dialect: .legacy)
        _ = try await gateway.answer(gateway.socket.sent.count, method: "session.resume", result: resumed(newer: 1))
        try await waitUntilOnMain { thread.isAttached }
        #expect(thread.newLine != nil)
        #expect(thread.lineLoads == 1)
    }

    @Test func leavingBeforeTheLoadCountsItAsUnreadInstead() async throws {
        let gateway = ScriptedGateway()
        let thread = await thread(gateway)
        thread.isVisible = true
        thread.isVisible = false
        try await load(thread, on: gateway, resumed(newer: 2))
        #expect(thread.newLine == nil)
        #expect(thread.lineLoads == 0)
    }

    @Test func sendingBeforeTheLoadMeansNoLine() async throws {
        let gateway = ScriptedGateway()
        let thread = await thread(gateway)
        thread.isVisible = true
        thread.send("Anything new?")
        try await load(thread, on: gateway, resumed(newer: 2))
        #expect(thread.newLine == nil)
        #expect(thread.lineLoads == 0)
    }

    /// Only the first load after coming on screen opens it: a later one places nothing.
    @Test func aLaterLoadPlacesNoLine() async throws {
        let gateway = ScriptedGateway()
        let thread = await thread(gateway)
        thread.isVisible = true
        try await load(thread, on: gateway, resumed(newer: 0))
        thread.detach()
        thread.open(knownID: "stored-1", dialect: .legacy)
        let resumes = gateway.socket.sent.count
        _ = try await gateway.answer(resumes, method: "session.resume", result: resumed(newer: 2))
        try await waitUntilOnMain { thread.isAttached }
        #expect(thread.newLine == nil)
        #expect(thread.lineLoads == 0)
    }

    /// The Mac doesn't place a line from a late load: none, and not a line load, so the
    /// conversation goes to the end as any load does.
    @Test func theMacPlacesNoLineAfterALoad() async throws {
        let gateway = ScriptedGateway()
        let thread = await thread(gateway)
        thread.placesLineAfterLoad = false
        thread.isVisible = true
        try await load(thread, on: gateway, resumed(newer: 2))
        #expect(thread.newLine == nil)
        #expect(thread.lineLoads == 0)
    }

    /// A load that fails drops the read time: a much later one mustn't place a line from it.
    @Test func aFailedLoadKeepsNoReadTime() async throws {
        let gateway = ScriptedGateway()
        let thread = await thread(gateway)
        thread.isVisible = true
        #expect(thread.readBeforeLoad == readUpTo)
        thread.open(knownID: "stored-1", dialect: .legacy)
        _ = try await gateway.answer(0, method: "session.resume", error: (4001, "no such session"))
        try await waitUntilOnMain { !thread.isOpening }
        #expect(thread.readBeforeLoad == nil)
    }

    /// Read on another device before the load lands: the line goes above what came after that.
    @Test func aReadElsewhereBeforeTheLoadMovesTheLine() async throws {
        let gateway = ScriptedGateway()
        let thread = await thread(gateway)
        thread.isVisible = true
        thread.adoptRead(at: Date(timeIntervalSince1970: 1_250))
        try await load(thread, on: gateway, resumed(newer: 2))
        #expect(lineItem(thread) == .assistant("New 2"))
    }

    /// A reply that arrives while you look at the chat isn't new: no line, as before, and the
    /// read time is dropped.
    @Test func aReplyYouWatchArriveIsNotNew() {
        let thread = ChatThread.sample(
            "scribe",
            state: ThreadState(history: [HistoryMessage(role: "user", text: "Hi", timestamp: 950)], running: false))
        thread.placesLineAfterLoad = true
        thread.lastViewed = readUpTo
        thread.isVisible = true
        for (type, payload) in [
            ("message.start", JSONValue.object([:])), ("message.delta", ["text": "Hello"]),
            ("message.complete", ["text": "Hello", "status": "complete"]),
        ] {
            thread.apply(GatewayEvent(type: type, sessionID: "sample", seq: nil, payload: payload))
        }
        #expect(thread.newLine == nil)
        #expect(thread.readBeforeLoad == nil)
    }

    /// A catch-up after a drop, while the chat is on screen, is its first load too: the reply it
    /// missed gets the line.
    @Test func aCatchUpOnScreenGetsTheLine() async throws {
        let recording = try RecordedGatewayTests.Recording("canonical-chat-turn")
        let catchUp = CatchUpTests()
        let link = CatchUpTests.Link()
        let thread = ChatThread(contactID: "scout", channel: { link.channel })
        thread.placesLineAfterLoad = true
        let (question, rest) = try await catchUp.startTurnThenDrop(thread, link: link, recording: recording, cut: 3)
        let epoch = try #require(rest.first?["replay_epoch"])
        // Back on screen before the link, read up to the question: the reply after it is new.
        thread.lastViewed = try #require(thread.state.items.last { $0.content == .user(question) }?.date)
        thread.isVisible = true
        #expect(thread.newLine == nil)

        let (channel, gateway) = try await catchUp.connect(recording)
        link.channel = channel
        thread.open(knownID: "local-chat", dialect: .canonical)
        _ = try await gateway.answer(
            0, method: "session.events.since",
            result: [
                "events": .array(rest), "truncated": false, "snapshot_required": false, "replay_epoch": epoch,
            ])
        let last = try #require(rest.last?["seq"]?.intValue)
        _ = try await gateway.answer(
            1, method: "session.resume", result: catchUp.resumedWithoutMessages(recording, last: last))
        try await waitUntilOnMain { thread.isAttached }

        #expect(lineItem(thread) == .assistant("ECHO: \(question)"))
        #expect(thread.lineLoads == 1)
        #expect(thread.unreadCount == 0)
    }
}
