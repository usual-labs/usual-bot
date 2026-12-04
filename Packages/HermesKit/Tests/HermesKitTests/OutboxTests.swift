import Foundation
import Testing

@testable import HermesKit

/// Writing while the gateway can't be reached: the message waits on this device and goes out once
/// the chat is attached, in order and once. The gateway's answers are scripted.
@MainActor
struct OutboxTests {
    /// Where the chat's socket goes, so a test can take the link away and bring it back.
    private final class Link {
        var channel: JSONRPCChannel?
    }

    private static let ready: JSONValue = [
        "jsonrpc": "2.0", "method": "event",
        "params": ["type": "gateway.ready", "payload": ["session_authority": true, "replay_epoch": "e1"]],
    ]

    private static let dashboardReady: JSONValue = [
        "jsonrpc": "2.0", "method": "event", "params": ["type": "gateway.ready", "payload": [:]],
    ]

    private let canonical: JSONValue = [
        "session_id": "local-chat", "running": false, "display_messages": [], "pending": [],
    ]
    private let running: JSONValue = [
        "session_id": "local-chat", "running": true, "execution_generation": 4,
        "display_messages": [["role": "user", "text": "Start"]],
        "pending": [["admission_id": "adm-0", "input_id": "first", "text": "Start", "status": "started"]],
    ]
    private let dashboard: JSONValue = ["session_id": "local-chat", "running": false, "messages": []]

    private func directory() -> URL {
        FileManager.default.temporaryDirectory.appending(path: "usualbot-outbox-\(UUID().uuidString)")
    }

    private func outbox(_ directory: URL? = nil) -> Outbox {
        let outbox = Outbox(directory: directory)
        outbox.load(for: testGateway)
        return outbox
    }

    /// A chat showing what was cached, with no link: it can't be sent to.
    private func chat(_ outbox: Outbox, link: Link = Link()) -> ChatThread {
        let cached = CachedThread(state: ThreadState(), lastViewed: nil, unreadCount: 0)
        let thread = ChatThread(contactID: "scout", cached: cached, channel: { link.channel })
        thread.outbox = outbox
        return thread
    }

    /// Brings the link up and attaches `thread`, as `AppModel` does once it's connected.
    private func connect(
        _ thread: ChatThread, over link: Link, resume: JSONValue, dialect: GatewayReady.Dialect = .canonical
    ) async throws -> (ScriptedGateway, Task<Void, Never>) {
        let gateway = ScriptedGateway()
        let channel = JSONRPCChannel(socket: gateway.socket, probeAfter: .noProbe)
        await channel.start()
        // The dashboard's `gateway.ready` says nothing of `session_authority`.
        try gateway.socket.deliver(dialect == .canonical ? Self.ready : Self.dashboardReady)
        _ = try await channel.waitUntilReady()
        link.channel = channel
        let events = channel.events
        let routing = Task { @MainActor in for await event in events { thread.apply(event) } }
        thread.open(knownID: "local-chat", dialect: dialect)
        _ = try await gateway.answer(0, method: "session.resume", result: resume)
        try await waitUntilOnMain { thread.isAttached }
        return (gateway, routing)
    }

    /// The `n`th `prompt.submit` the gateway has been sent, answered once it's there. With `drop`
    /// the socket closes instead, as a link does when it goes as the gateway has the message.
    @discardableResult
    private func answerSubmit(
        _ gateway: ScriptedGateway, _ n: Int, result: JSONValue? = nil, error: (Int, String)? = nil,
        data: JSONValue? = nil, drop: Bool = false
    ) async throws -> JSONValue {
        let isSubmit: @Sendable (JSONValue) -> Bool = { $0["method"]?.stringValue == "prompt.submit" }
        try await waitUntil { gateway.socket.sent.filter(isSubmit).count > n }
        if drop {
            let request = gateway.socket.sent.filter(isSubmit)[n]
            gateway.socket.close()
            return request["params"] ?? .null
        }
        return try await gateway.reply(to: "prompt.submit", number: n, result: result, error: error, data: data)
    }

    private func submits(_ gateway: ScriptedGateway) -> [JSONValue] {
        gateway.socket.sent.filter { $0["method"]?.stringValue == "prompt.submit" }
    }

    private let queued: JSONValue = ["admission_id": "adm-1", "status": "queued"]

    // MARK: - Order

    @Test func messagesWrittenOfflineGoOutInOrderOnceTheChatIsAttached() async throws {
        let outbox = outbox()
        let link = Link()
        let thread = chat(outbox, link: link)
        #expect(thread.canHold)
        thread.send("again")
        thread.send("and then the logs")
        #expect(thread.outgoing.map(\.text) == ["again", "and then the logs"])
        #expect(thread.state.items.isEmpty)

        let (gateway, routing) = try await connect(thread, over: link, resume: canonical)
        defer { routing.cancel() }
        // One at a time: the second isn't sent until the gateway has answered for the first.
        let first = try await answerSubmit(gateway, 0, result: queued)
        #expect(first["text"] == "again")
        #expect(submits(gateway).count == 1)
        let second = try await answerSubmit(gateway, 1, result: queued)
        #expect(second["text"] == "and then the logs")
        try await waitUntilOnMain { outbox["scout"].isEmpty }
        // Each goes under the ID it was written with.
        #expect(first["submission_id"] != second["submission_id"])
    }

    @Test func aNewMessageDoesNotPassOnesStillWaitingOnceAttached() async throws {
        let outbox = outbox()
        let link = Link()
        let thread = chat(outbox, link: link)
        thread.send("first")
        let (gateway, routing) = try await connect(thread, over: link, resume: canonical)
        defer { routing.cancel() }
        // Attached and sending the first: a message written now still waits for its turn.
        thread.send("second")
        try await answerSubmit(gateway, 0, result: queued)
        let second = try await answerSubmit(gateway, 1, result: queued)
        #expect(second["text"] == "second")
    }

    @Test func aCommandIsNotHeld() throws {
        let outbox = outbox()
        let thread = chat(outbox)
        thread.send("/model")
        #expect(thread.outgoing.isEmpty)
        #expect(outbox["scout"].isEmpty)
    }

    // MARK: - Exactly once

    @Test func aTryThatGetsNoAnswerIsMadeAgainUnderTheSameID() async throws {
        let outbox = outbox()
        let link = Link()
        let thread = chat(outbox, link: link)
        thread.send("again")
        let (gateway, routing) = try await connect(thread, over: link, resume: canonical)
        // The link goes as the gateway has the message: its answer never comes.
        let sent = try await answerSubmit(gateway, 0, drop: true)
        routing.cancel()
        try await waitUntilOnMain { outbox["scout"].first?.status == .waiting }
        thread.detach()
        link.channel = nil
        // Kept, shown as waiting again, and not shown as sent.
        #expect(thread.outgoing.map(\.text) == ["again"])
        #expect(thread.queue.isEmpty)

        let (second, secondRouting) = try await connect(thread, over: link, resume: canonical)
        defer { secondRouting.cancel() }
        // The gateway had it after all: it answers with the first receipt, not a second message.
        let again = try await answerSubmit(second, 0, result: ["status": "terminal", "outcome": "complete"])
        #expect(again["submission_id"] == sent["submission_id"])
        try await waitUntilOnMain { outbox["scout"].isEmpty }
        #expect(submits(second).count == 1)
        #expect(thread.queue.isEmpty)
    }

    @Test func anAppThatEndedMidSendSendsAgainUnderTheSameIDAfterARelaunch() async throws {
        let directory = directory()
        defer { try? FileManager.default.removeItem(at: directory) }
        let before = outbox(directory)
        let link = Link()
        let thread = chat(before, link: link)
        thread.send("again")
        let written = try #require(before["scout"].first)
        let (gateway, routing) = try await connect(thread, over: link, resume: canonical)
        defer { routing.cancel() }
        // Sent, and the app ends before the answer: the file says an attempt was made.
        let sent = try await answerSubmit(gateway, 0, drop: true)
        _ = sent
        #expect(outbox(directory)["scout"].first?.status == .sending)

        let relaunched = outbox(directory)
        #expect(relaunched["scout"].map(\.id) == [written.id])
        #expect(relaunched["scout"].first?.written == written.written)
        let link2 = Link()
        let thread2 = chat(relaunched, link: link2)
        #expect(thread2.outgoing.map(\.text) == ["again"])
        let (second, secondRouting) = try await connect(thread2, over: link2, resume: canonical)
        defer { secondRouting.cancel() }
        let again = try await answerSubmit(second, 0, result: ["status": "terminal", "outcome": "complete"])
        #expect(again["submission_id"] == .string(written.id))
        try await waitUntilOnMain { relaunched["scout"].isEmpty }
        // The file is gone with the last message, so a third launch has nothing to send.
        #expect(outbox(directory)["scout"].isEmpty)
    }

    @Test func messagesWrittenOfflineSurviveARelaunchInOrderWithTheirTimes() throws {
        let directory = directory()
        defer { try? FileManager.default.removeItem(at: directory) }
        let before = outbox(directory)
        let thread = chat(before)
        thread.send("one")
        thread.send("two")
        let written = before["scout"]

        let after = outbox(directory)
        #expect(after["scout"] == written)
        #expect(after["scout"].map(\.text) == ["one", "two"])
        // Another gateway's chats have their own.
        let elsewhere = Outbox(directory: directory)
        elsewhere.load(for: try GatewayAddress(parsing: "10.0.0.1:9119"))
        #expect(elsewhere["scout"].isEmpty)
    }

    // MARK: - Failures

    @Test func aMessageTheGatewayRefusesIsKeptAndHoldsUpTheOnesBehindIt() async throws {
        let outbox = outbox()
        let link = Link()
        let thread = chat(outbox, link: link)
        thread.send("first")
        thread.send("second")
        let (gateway, routing) = try await connect(thread, over: link, resume: canonical)
        defer { routing.cancel() }
        try await answerSubmit(gateway, 0, error: (-32000, "session is closed"))
        try await waitUntilOnMain { outbox["scout"].first?.status == .rejected("session is closed") }
        // Not dropped, and nothing goes past it.
        #expect(thread.outgoing.map(\.text) == ["first", "second"])
        #expect(submits(gateway).count == 1)

        thread.retry(try #require(thread.outgoing.first))
        try await answerSubmit(gateway, 1, result: queued)
        let second = try await answerSubmit(gateway, 2, result: queued)
        #expect(second["text"] == "second")
        try await waitUntilOnMain { outbox["scout"].isEmpty }
    }

    @Test func removingARefusedMessageLetsTheNextOneGo() async throws {
        let outbox = outbox()
        let link = Link()
        let thread = chat(outbox, link: link)
        thread.send("first")
        thread.send("second")
        let (gateway, routing) = try await connect(thread, over: link, resume: canonical)
        defer { routing.cancel() }
        try await answerSubmit(gateway, 0, error: (-32000, "session is closed"))
        try await waitUntilOnMain { outbox["scout"].first?.blocksTheRest == true }
        thread.remove(try #require(thread.outgoing.first))
        let next = try await answerSubmit(gateway, 1, result: queued)
        #expect(next["text"] == "second")
    }

    @Test func editingAWaitingMessageTakesItBackIntoTheBox() {
        let outbox = outbox()
        let thread = chat(outbox)
        thread.send("again")
        thread.edit(thread.outgoing[0])
        #expect(thread.prefill == "again")
        #expect(thread.outgoing.isEmpty)
    }

    @Test func onTheDashboardATryThatMayHaveGoneOutIsLeftForYouToDecide() async throws {
        let outbox = outbox()
        let link = Link()
        let thread = chat(outbox, link: link)
        thread.send("again")
        thread.send("second")
        let (gateway, routing) = try await connect(thread, over: link, resume: dashboard, dialect: .legacy)
        // The dashboard has no ID to tell a second try from a new message.
        let sent = try await answerSubmit(gateway, 0, drop: true)
        #expect(sent["submission_id"] == nil)
        routing.cancel()
        try await waitUntilOnMain { outbox["scout"].first?.status == .unsure }
        // Not on screen as sent, and the second isn't sent past it.
        #expect(thread.state.items.isEmpty)
        #expect(thread.outgoing.map(\.text) == ["again", "second"])
        #expect(submits(gateway).count == 1)
    }

    @Test func aRefusalAboutTheMomentIsTriedAgainAtTheNextRosterRead() async throws {
        let model = AppModel(
            tokenStore: MemoryTokenStore(), http: ScriptedHTTP { _ in (200, "{}") },
            defaults: UserDefaults(suiteName: UUID().uuidString)!,
            cache: OfflineCache(directory: .temporaryDirectory.appending(path: UUID().uuidString)),
            makeSocket: { _ in FakeSocket() })
        let gateway = ScriptedGateway()
        let channel = JSONRPCChannel(socket: gateway.socket, probeAfter: .noProbe)
        await channel.start()
        try gateway.socket.deliver(Self.ready)
        _ = try await channel.waitUntilReady()
        let thread = model.thread(for: Contact(id: "scout", name: "Scout", details: AgentDetails(profile: "scout")))
        model.outbox.append(OutboxMessage(text: "again"), to: "scout")
        model.channel = channel
        model.link = .online(.canonical)
        thread.open(knownID: "local-chat", dialect: .canonical)
        try await gateway.reply(to: "session.resume", result: canonical)

        // Hermes is restarting: nothing is wrong with the message.
        let first = try await answerSubmit(
            gateway, 0, error: (4001, "runtime_draining"), data: ["reason": "runtime_draining"])
        try await waitUntilOnMain { model.outbox["scout"].first?.status == .waiting && thread.queue.isEmpty }

        async let read: Void = model.refreshRoster(on: channel)
        try await gateway.reply(to: "profiles.list", result: ["profiles": [["name": "scout"]]])
        try await gateway.reply(to: "groups.list", error: (4004, "no rooms"))
        try await read
        let again = try await answerSubmit(gateway, 1, result: queued)
        #expect(again["submission_id"] == first["submission_id"])
        try await waitUntilOnMain { model.outbox["scout"].isEmpty }
    }

    // MARK: - What goes at once

    /// A chat attached to a running reply, with a message from offline that the gateway turned down.
    private func heldUpChat(
        _ outbox: Outbox, pending: [JSONValue] = []
    ) async throws -> (ChatThread, ScriptedGateway, Task<Void, Never>) {
        let link = Link()
        let thread = chat(outbox, link: link)
        thread.send("first")
        var snapshot = running
        if case .object(var fields) = snapshot, case .array(let rows) = fields["pending"] {
            fields["pending"] = .array(rows + pending)
            snapshot = .object(fields)
        }
        let (gateway, routing) = try await connect(thread, over: link, resume: snapshot)
        try await answerSubmit(gateway, 0, error: (-32000, "session is closed"))
        try await waitUntilOnMain { thread.outgoing.first?.blocksTheRest == true }
        return (thread, gateway, routing)
    }

    @Test func aMessageQueuedBehindOneThatWasNotSentWaitsWithIt() async throws {
        let outbox = outbox()
        let (thread, gateway, routing) = try await heldUpChat(outbox)
        defer { routing.cancel() }
        thread.enqueue("second")
        #expect(thread.outgoing.map(\.text) == ["first", "second"])
        #expect(thread.queue.isEmpty)
        #expect(submits(gateway).count == 1)
    }

    @Test func anAnswerToAQuestionDoesNotWaitBehindIt() async throws {
        let outbox = outbox()
        let (thread, _, routing) = try await heldUpChat(outbox)
        defer { routing.cancel() }
        let request = ServerRequest(
            id: "srq-1", method: "clarify",
            params: ["session_id": "local-chat", "questions": [["qid": "q0", "question": "Which colour?"]]])
        thread.receive(try #require(ClarifyPrompt(request)))
        thread.send("blue")
        #expect(thread.questions.isEmpty)
        #expect(thread.outgoing.map(\.text) == ["first"])
    }

    @Test func sendNowDoesNotWaitBehindIt() async throws {
        let outbox = outbox()
        let elsewhere: JSONValue = [
            "admission_id": "adm-2", "input_id": "other", "text": "use the staging one", "status": "queued",
            "controls": ["steer"],
        ]
        let (thread, gateway, routing) = try await heldUpChat(outbox, pending: [elsewhere])
        defer { routing.cancel() }
        thread.sendNow(try #require(thread.queue.first))
        try await gateway.reply(to: "prompt.cancel", result: ["status": "terminal", "outcome": "cancelled"])
        let steered = try await gateway.reply(to: "session.steer", result: ["status": "queued"])
        #expect(steered["text"] == "use the staging one")
        #expect(thread.outgoing.map(\.text) == ["first"])
    }

    // MARK: - A reply running

    @Test func whileAReplyRunsWhatWaitedJoinsTheGatewaysQueue() async throws {
        let outbox = outbox()
        let link = Link()
        let thread = chat(outbox, link: link)
        thread.send("then the logs")
        let (gateway, routing) = try await connect(thread, over: link, resume: running)
        defer { routing.cancel() }
        let sent = try await answerSubmit(gateway, 0, result: queued)
        #expect(sent["text"] == "then the logs")
        try await waitUntilOnMain { outbox["scout"].isEmpty }
        // Behind the running reply, as one queued there: it isn't shown as sent until its turn.
        #expect(thread.queue.map(\.text) == ["then the logs"])
        #expect(thread.outgoing.isEmpty)
        #expect(thread.state.items.count == 1)
    }

    // MARK: - Signing in

    @Test func aSignInThatEndedKeepsWhatWaitsButSigningOutDeletesIt() throws {
        let directory = directory()
        defer { try? FileManager.default.removeItem(at: directory) }
        let model = AppModel(
            tokenStore: MemoryTokenStore(), http: ScriptedHTTP { _ in (200, "{}") },
            defaults: UserDefaults(suiteName: UUID().uuidString)!,
            cache: OfflineCache(directory: .temporaryDirectory.appending(path: UUID().uuidString)),
            outboxDirectory: directory, makeSocket: { _ in FakeSocket() })
        model.outbox.load(for: testGateway)
        model.outbox.append(OutboxMessage(text: "again"), to: "scout")

        // The sign-in expired: the messages stay, and nothing can send them until you sign in.
        model.signInEnded(on: testGateway)
        #expect(model.session == .signedOut)
        #expect(model.outbox["scout"].isEmpty)
        let kept = outbox(directory)
        #expect(kept["scout"].map(\.text) == ["again"])

        // Signed in again to the same gateway, they're back.
        model.outbox.load(for: testGateway)
        #expect(model.outbox["scout"].map(\.text) == ["again"])
        model.signOut()
        #expect(outbox(directory)["scout"].isEmpty)
    }

    @Test func aBotRenamedOrDeletedTakesItsWaitingMessagesWithIt() {
        let outbox = outbox()
        outbox.append(OutboxMessage(text: "again"), to: "scout")
        outbox.move(from: "scout", to: "ranger")
        #expect(outbox["ranger"].map(\.text) == ["again"] && outbox["scout"].isEmpty)
        outbox.forget("ranger")
        #expect(outbox["ranger"].isEmpty)
    }
}

extension ScriptedGateway {
    /// The request for `method` number `number` (0-based), answered once it's there, whatever else
    /// was sent around it.
    @discardableResult
    func reply(
        to method: String, number: Int = 0, result: JSONValue? = nil, error: (Int, String)? = nil,
        data: JSONValue? = nil
    ) async throws -> JSONValue {
        let socket = socket
        try await waitUntil { socket.sent.filter { $0["method"]?.stringValue == method }.count > number }
        let indices = socket.sent.indices.filter { socket.sent[$0]["method"]?.stringValue == method }
        return try await answer(indices[number], method: method, result: result, error: error, data: data)
    }
}
