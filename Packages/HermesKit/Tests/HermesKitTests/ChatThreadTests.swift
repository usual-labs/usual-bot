import Foundation
import Testing

@testable import HermesKit

@MainActor
struct ChatThreadTests {
    private let approvalRequest: JSONValue = [
        "id": "srq-1", "method": "approval",
        "params": [
            "session_id": "live-1", "request_id": "r1", "command": "git push -u origin main",
            "description": "Push to a remote", "choices": ["once", "session", "always", "deny"],
        ],
    ]

    /// Opens a thread against a scripted gateway; `resume` is the `session.resume` result.
    private func openThread(
        resume: JSONValue, cached: CachedThread? = nil, visible: Bool = false, wasRead: (() -> Void)? = nil
    ) async throws -> (ChatThread, ScriptedGateway) {
        let gateway = ScriptedGateway()
        let channel = JSONRPCChannel(socket: gateway.socket, heartbeatInterval: .noProbe, probeAfter: .noProbe)
        await channel.start()
        let thread = ChatThread(contactID: "hermes", cached: cached, channel: { channel })
        thread.wasRead = wasRead
        thread.isVisible = visible
        thread.open(knownID: "stored-1", dialect: .legacy)
        _ = try await gateway.answer(0, method: "session.resume", result: resume)
        try await waitUntilOnMain { thread.isAttached }
        return (thread, gateway)
    }

    private func event(_ type: String, _ payload: JSONValue = [:]) -> GatewayEvent {
        GatewayEvent(type: type, sessionID: "live-1", seq: nil, payload: payload)
    }

    @Test func approvalsStillWaitingArriveWithTheChat() async throws {
        let (thread, gateway) = try await openThread(resume: [
            "session_id": "live-1", "running": true, "messages": .array([]),
            "open_requests": .array([approvalRequest]),
        ])
        let approval = try #require(thread.approvals.first)
        #expect(approval.command == "git push -u origin main")
        #expect(approval.choices == [.once, .session, .always, .deny])
        #expect(thread.activity == .needsYou)

        thread.answer(approval, with: .once)
        try await waitUntil { gateway.socket.sent.count == 2 }
        #expect(gateway.socket.sent[1] == ["jsonrpc": "2.0", "id": "srq-1", "result": ["choice": "once"]])
        #expect(thread.approvals.isEmpty)
        #expect(
            thread.state.items.last?.content
                == .approvals([AnsweredApproval(command: "git push -u origin main", choice: .once)]))
        #expect(thread.activity == .working)
    }

    @Test func expiredApprovalIsWithdrawnWithANotice() async throws {
        let (thread, _) = try await openThread(resume: [
            "session_id": "live-1", "running": true, "messages": .array([]),
            "open_requests": .array([approvalRequest]),
        ])
        thread.apply(event("request.cancel", ["id": "srq-1", "method": "approval", "reason": "timeout"]))
        #expect(thread.approvals.isEmpty)
        #expect(
            thread.state.items.last?.content
                == .notice("Nobody answered in time, so “git push -u origin main” didn't run."))
    }

    @Test func messageWhileWorkingSteersTheTurn() async throws {
        let (thread, gateway) = try await openThread(resume: [
            "session_id": "live-1", "running": true, "messages": .array([]),
        ])
        thread.send("Use the staging branch instead")
        let params = try await gateway.answer(1, method: "session.steer", result: ["status": "queued"])
        #expect(params == ["session_id": "live-1", "text": "Use the staging branch instead"])
        #expect(thread.state.items.map(\.content) == [.user("Use the staging branch instead")])
        #expect(thread.state.isRunning)
    }

    @Test func steerThatMissesTheTurnBecomesTheNextMessage() async throws {
        let (thread, gateway) = try await openThread(resume: [
            "session_id": "live-1", "running": true, "messages": .array([]),
        ])
        thread.send("One more thing")
        _ = try await gateway.answer(1, method: "session.steer", result: ["status": "rejected"])
        let params = try await gateway.answer(2, method: "prompt.submit", result: ["status": "streaming"])
        #expect(params["text"] == "One more thing")
        #expect(thread.state.isRunning)
    }

    @Test func runningTurnResumesWithItsPartialReply() async throws {
        let (thread, _) = try await openThread(resume: [
            "session_id": "live-1", "running": true,
            "messages": .array([["role": "user", "text": "Earlier"], ["role": "assistant", "text": "Answer"]]),
            "inflight": ["user": "Now this", "assistant": "Working on i", "streaming": true],
        ])
        #expect(thread.state.items.map(\.content) == [.user("Earlier"), .assistant("Answer"), .user("Now this")])
        #expect(thread.state.draft == "Working on i")
        thread.apply(event("message.delta", ["text": "t."]))
        thread.apply(event("message.complete", ["status": "complete", "text": "Working on it."]))
        #expect(thread.state.items.last?.content == .assistant("Working on it."))
    }

    @Test func unreadCountsRepliesSinceYouLastLooked() async throws {
        let lastViewed = Date(timeIntervalSince1970: 1_000)
        let cached = CachedThread(state: ThreadState(), lastViewed: lastViewed, unreadCount: 0)
        let (thread, _) = try await openThread(
            resume: [
                "session_id": "live-1", "running": false,
                "messages": .array([
                    ["role": "assistant", "text": "Old", "timestamp": 900],
                    ["role": "user", "text": "Question", "timestamp": 1_100],
                    ["role": "assistant", "text": "New 1", "timestamp": 1_200],
                    ["role": "assistant", "text": "New 2", "timestamp": 1_300],
                ]),
            ], cached: cached)
        #expect(thread.unreadCount == 2)

        thread.apply(event("message.start"))
        thread.apply(event("message.complete", ["status": "complete", "text": "Live reply"]))
        #expect(thread.unreadCount == 3)

        thread.isVisible = true
        #expect(thread.unreadCount == 0)
        thread.apply(event("message.start"))
        thread.apply(event("message.complete", ["status": "complete", "text": "Seen reply"]))
        #expect(thread.unreadCount == 0)
    }

    @Test func firstSightOfAChatHasNothingUnread() async throws {
        let (thread, _) = try await openThread(resume: [
            "session_id": "live-1", "running": false,
            "messages": .array([["role": "assistant", "text": "Hi", "timestamp": 1_200]]),
        ])
        #expect(thread.unreadCount == 0)
    }

    @Test func firstSightOffScreenIsntReadOnTheGateway() async throws {
        // A new device keeps every Bot's chat attached: telling the gateway would clear what's
        // unread on your other devices for chats nobody looked at.
        final class Reads { var count = 0 }
        let reads = Reads()
        let (thread, _) = try await openThread(
            resume: [
                "session_id": "live-1", "running": false,
                "messages": .array([["role": "assistant", "text": "Hi", "timestamp": 1_200]]),
            ], wasRead: { reads.count += 1 })
        #expect(thread.lastViewed != nil)
        #expect(reads.count == 0)
        thread.isVisible = true
        #expect(reads.count == 1)
    }

    /// Shaped like the clarify requests a real gateway sent (one question, two choices).
    private let clarifyRequest: JSONValue = [
        "id": "srq-2", "method": "clarify",
        "params": [
            "session_id": "live-1",
            "questions": [
                [
                    "qid": "q0", "question": "Delete the test folder now?", "choices": ["Yes", "No"],
                    "multi_select": false,
                ]
            ],
        ],
    ]

    @Test func questionsAreAnsweredFromTheChat() async throws {
        let (thread, gateway) = try await openThread(resume: [
            "session_id": "live-1", "running": true, "messages": [], "open_requests": [clarifyRequest],
        ])
        let prompt = try #require(thread.questions.first)
        #expect(prompt.questions.map(\.choices) == [["Yes", "No"]])
        #expect(thread.activity == .needsYou)

        thread.answer(prompt, with: ["q0": ["Yes"]])
        try await waitUntil { gateway.socket.sent.count == 2 }
        #expect(
            gateway.socket.sent[1] == [
                "jsonrpc": "2.0", "id": "srq-2", "result": ["answers": ["q0": "Yes"], "outcome": "submitted"],
            ])
        #expect(thread.questions.isEmpty)
        #expect(thread.state.items.last?.content == .user("Yes"))
    }

    @Test func answersToSeveralQuestionsKeepTheirQuestions() async throws {
        let request: JSONValue = [
            "id": "srq-2", "method": "clarify",
            "params": [
                "session_id": "live-1",
                "questions": [
                    ["qid": "q0", "question": "Which folder?", "choices": ["A", "B"]],
                    ["qid": "q1", "question": "When?"],
                ],
            ],
        ]
        let (thread, gateway) = try await openThread(resume: [
            "session_id": "live-1", "running": true, "messages": [], "open_requests": [request],
        ])
        let prompt = try #require(thread.questions.first)
        thread.answer(prompt, with: ["q0": ["B"], "q1": ["Friday"]])
        try await waitUntil { gateway.socket.sent.count == 2 }
        // The card goes, so your message says what each answer was to.
        #expect(thread.state.items.last?.content == .user("Which folder?\nB\n\nWhen?\nFriday"))
    }

    @Test func aMessageInTheBoxAnswersTheQuestion() async throws {
        let (thread, gateway) = try await openThread(resume: [
            "session_id": "live-1", "running": true, "messages": [], "open_requests": [clarifyRequest],
        ])
        #expect(thread.questionTheBoxAnswers?.id == thread.questions.first?.id)

        thread.send("Not yet, keep it until Friday")
        try await waitUntil { gateway.socket.sent.count == 2 }
        // An answer to the question, not a steer.
        #expect(
            gateway.socket.sent[1] == [
                "jsonrpc": "2.0", "id": "srq-2",
                "result": ["answers": ["q0": "Not yet, keep it until Friday"], "outcome": "submitted"],
            ])
        #expect(thread.questions.isEmpty)
        #expect(thread.questionTheBoxAnswers == nil)
    }

    @Test func theBoxSteersWhenTheCardNeedsMoreThanOneAnswer() async throws {
        let request: JSONValue = [
            "id": "srq-2", "method": "clarify",
            "params": [
                "session_id": "live-1",
                "questions": [
                    ["qid": "q0", "question": "Which folders?", "choices": ["A", "B"], "multi_select": true]
                ],
            ],
        ]
        let (thread, gateway) = try await openThread(resume: [
            "session_id": "live-1", "running": true, "messages": [], "open_requests": [request],
        ])
        #expect(thread.questionTheBoxAnswers == nil)
        thread.send("Use the staging branch instead")
        _ = try await gateway.answer(1, method: "session.steer", result: ["status": "queued"])
        #expect(thread.questions.count == 1)
    }

    @Test func skippingAQuestionCancelsIt() async throws {
        let (thread, gateway) = try await openThread(resume: [
            "session_id": "live-1", "running": true, "messages": [], "open_requests": [clarifyRequest],
        ])
        thread.skip(try #require(thread.questions.first))
        try await waitUntil { gateway.socket.sent.count == 2 }
        #expect(gateway.socket.sent[1] == ["jsonrpc": "2.0", "id": "srq-2", "result": ["outcome": "cancelled"]])
    }

    @Test func multiSelectAnswersAreSentAsAList() throws {
        let request = ServerRequest(
            id: "srq-3", method: "clarify",
            params: [
                "session_id": "s",
                "questions": [["qid": "q0", "question": "Which?", "choices": ["A", "B", "C"], "multi_select": true]],
            ])
        let question = try #require(ClarifyPrompt(request)?.questions.first)
        #expect(question.allowsMultiple)
        #expect(ClarifyPrompt.encode(["A", "C"], for: question) == #"["A","C"]"#)
        #expect(ClarifyPrompt(ServerRequest(id: "x", method: "clarify", params: ["session_id": "s"])) == nil)
    }

    @Test func gatewayCopyReplacesTheCachedTranscript() async throws {
        let cached = CachedThread(
            state: ThreadState(history: [HistoryMessage(role: "user", text: "Cached")], running: false),
            lastViewed: nil, unreadCount: 0)
        let (thread, _) = try await openThread(
            resume: [
                "session_id": "live-1", "running": false,
                "messages": .array([["role": "user", "text": "Earlier"], ["role": "assistant", "text": "Latest"]]),
            ], cached: cached)
        #expect(thread.state.items.map(\.content) == [.user("Earlier"), .assistant("Latest")])
        // Item 0 now means a different message, so the view must start over.
        #expect(thread.transcriptLoad == 1)
    }

    @Test func cachedChatShowsWhileOfflineButCannotSend() {
        var state = ThreadState()
        state.sendLocally("Cached question")
        let cached = CachedThread(state: state.trimmed(to: 60), lastViewed: nil, unreadCount: 1)
        let thread = ChatThread(contactID: "hermes", cached: cached, channel: { nil })
        #expect(thread.phase == .ready)
        #expect(thread.state.items.map(\.content) == [.user("Cached question")])
        #expect(!thread.state.isRunning)
        #expect(!thread.canSend)
        #expect(thread.unreadCount == 1)
    }
}

struct ServerRequestTests {
    @Test func channelSurfacesRequestsAndAnswersThemByID() async throws {
        let socket = FakeSocket()
        let channel = JSONRPCChannel(socket: socket, heartbeatInterval: .noProbe, probeAfter: .noProbe)
        await channel.start()
        socket.deliver(#"{"jsonrpc":"2.0","id":"srq-9","method":"clarify","params":{"session_id":"s","questions":[]}}"#)
        var requests = channel.requests.makeAsyncIterator()
        let request = try #require(await requests.next())
        #expect(request.id == "srq-9")
        #expect(request.method == "clarify")
        #expect(request.sessionID == "s")

        await channel.decline("srq-9", code: -32601, message: "nope")
        await channel.respond(to: "srq-10", result: ["choice": "deny"])
        try await waitUntil { socket.sent.count == 2 }
        #expect(socket.sent[0] == ["jsonrpc": "2.0", "id": "srq-9", "error": ["code": -32601, "message": "nope"]])
        #expect(socket.sent[1] == ["jsonrpc": "2.0", "id": "srq-10", "result": ["choice": "deny"]])
    }

    @Test func approvalAlwaysOffersDeny() throws {
        let request = ServerRequest(
            id: "srq-1", method: "approval",
            params: ["session_id": "s", "command": "rm -rf build", "choices": ["once"]])
        let approval = try #require(ApprovalPrompt(request))
        #expect(approval.choices == [.once, .deny])
        #expect(ApprovalPrompt(ServerRequest(id: "x", method: "clarify", params: ["session_id": "s"])) == nil)
    }
}

struct OfflineCacheTests {
    @Test func roundTripsAndDeletes() throws {
        let directory = FileManager.default.temporaryDirectory.appending(path: "usualbot-cache-\(UUID().uuidString)")
        defer { try? FileManager.default.removeItem(at: directory) }
        let cache = OfflineCache(directory: directory)
        var state = ThreadState()
        state.sendLocally("Hi")
        let snapshot = OfflineCache.Snapshot(
            contacts: [Contact(id: "hermes", name: "Hermes", tint: "#6E7BFF", chatID: "c1")],
            threads: [
                "hermes": CachedThread(
                    state: state.trimmed(to: 60), lastViewed: Date(timeIntervalSince1970: 5), unreadCount: 2)
            ])

        try cache.save(snapshot, for: testGateway)
        #expect(cache.load(for: testGateway) == snapshot)
        #expect(cache.load(for: try GatewayAddress(parsing: "10.0.0.1:9119")) == nil)
        let files = try FileManager.default.contentsOfDirectory(atPath: directory.path)
        #expect(files.count == 1 && !files[0].contains("100.83"))

        cache.delete(for: testGateway)
        #expect(cache.load(for: testGateway) == nil)
    }

    @Test func aWriteQueuedEarlierNeverLandsAfterANewerOne() throws {
        let directory = FileManager.default.temporaryDirectory.appending(path: "usualbot-cache-\(UUID().uuidString)")
        defer { try? FileManager.default.removeItem(at: directory) }
        let cache = OfflineCache(directory: directory)
        func snapshot(_ name: String) -> OfflineCache.Snapshot {
            OfflineCache.Snapshot(
                contacts: [Contact(id: "hermes", name: name, tint: "#6E7BFF", chatID: "c1")], threads: [:])
        }

        cache.saveLater(snapshot("Older"), for: testGateway) { _ in }
        try cache.save(snapshot("Newer"), for: testGateway)
        #expect(cache.load(for: testGateway) == snapshot("Newer"))
    }
}
