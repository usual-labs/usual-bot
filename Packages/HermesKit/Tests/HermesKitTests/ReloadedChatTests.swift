import Foundation
import Testing

@testable import HermesKit

/// A chat loaded again from the gateway, after a relaunch or a reconnect, keeps what this device
/// saw live that Hermes doesn't store: a command's time and failure, and where a turn was stopped.
@MainActor
struct ReloadedChatTests {
    private func event(_ type: String, _ payload: JSONValue = [:]) -> GatewayEvent {
        GatewayEvent(type: type, sessionID: "live-1", seq: nil, payload: payload)
    }

    private let command = "for i in 1 2 3 4 5 6; do echo $i; sleep 4; done"

    /// The turn as the Mac showed it: a reply, then a command stopped after 23 s, then Stopped.
    private func stoppedLive() -> ThreadState {
        var state = ThreadState(history: [HistoryMessage(role: "user", text: "Run it", timestamp: 100)], running: false)
        state.apply(event("message.start"))
        state.apply(event("message.delta", ["text": "Running that now."]))
        state.apply(
            event(
                "tool.start",
                [
                    "tool_id": "call-1", "name": "terminal", "context": "for i in 1 2 3",
                    "args": ["command": .string(command)],
                ]))
        state.apply(
            event(
                "tool.complete",
                [
                    "tool_id": "call-1", "name": "terminal", "duration_s": 23,
                    "result": .string(#"{"output": "1\n2", "exit_code": 130, "error": "Interrupted"}"#),
                ]))
        state.apply(event("message.complete", ["status": "interrupted"]))
        return state
    }

    /// What `session.resume` sends back for that turn and the one after: the tool row has no result
    /// or time, and the stop closed on a hidden row, which isn't sent.
    private var stoppedHistory: JSONValue {
        .array([
            ["role": "user", "text": "Run it", "timestamp": 100],
            ["role": "assistant", "text": "Running that now.", "timestamp": 101],
            [
                "role": "tool", "name": "terminal", "context": "for i in 1 2 3", "tool_call_id": "call-1",
                "timestamp": 124, "args": ["command": .string(command)],
            ],
            ["role": "user", "text": "After that, tell me the date.", "timestamp": 130],
            ["role": "assistant", "text": "Today's date is December 6, 2026.", "timestamp": 135],
        ])
    }

    private func steps(_ state: ThreadState) -> [ToolStep] {
        state.items.flatMap { item -> [ToolStep] in
            if case .activity(let steps) = item.content { return steps }
            return []
        }
    }

    @Test func aStoppedCommandKeepsItsTimeFailureAndStoppedLine() throws {
        var reloaded = ThreadState(history: try stoppedHistory.decode([HistoryMessage].self), running: false)
        reloaded.keepLiveDetails(from: stoppedLive())

        let step = try #require(steps(reloaded).first)
        #expect(step.state == .failed)
        #expect(step.duration == 23)
        #expect(step.exitCode == 130)
        #expect(step.output?.contains("Interrupted") == true)
        let contents = reloaded.items.map(\.content)
        let activity = try #require(contents.firstIndex { if case .activity = $0 { true } else { false } })
        #expect(contents[activity + 1] == .notice("Stopped"))
        #expect(contents[activity + 2] == .user("After that, tell me the date."))
        #expect(contents.count(where: { $0 == .notice("Stopped") }) == 1)
    }

    @Test func aStepHistoryDoesntMatchKeepsWhatHistorySays() throws {
        // Another call, at the same place, isn't this one.
        let history: [HistoryMessage] = [
            HistoryMessage(role: "user", text: "Run it", timestamp: 100),
            HistoryMessage(role: "tool", name: "terminal", context: "ls", toolCallId: "call-2", timestamp: 104),
        ]
        var reloaded = ThreadState(history: history, running: false)
        reloaded.keepLiveDetails(from: stoppedLive())
        let step = try #require(steps(reloaded).first)
        #expect(step.state == .done)
        #expect(step.duration == nil)
        #expect(!reloaded.items.map(\.content).contains(.notice("Stopped")))
    }

    @Test func aReplyStoppedMidwayIsStoppedInHistoryToo() throws {
        // Hermes marks the words it kept of a stopped reply, so any device can say so.
        let history = try JSONValue.array([
            ["role": "user", "text": "Write a poem", "timestamp": 100],
            [
                "role": "assistant", "text": "Roses are", "timestamp": 104,
                "display_metadata": ["interrupted": true],
            ],
            ["role": "user", "text": "Never mind", "timestamp": 110],
        ]).decode([HistoryMessage].self)
        var reloaded = ThreadState(history: history, running: false)
        #expect(
            reloaded.items.map(\.content) == [
                .user("Write a poem"), .assistant("Roses are"), .notice("Stopped"), .user("Never mind"),
            ])

        // The same stop seen live here isn't said twice.
        var live = ThreadState(history: Array(history.prefix(1)), running: false)
        live.apply(event("message.start"))
        live.apply(event("message.delta", ["text": "Roses are"]))
        live.apply(event("message.complete", ["status": "interrupted"]))
        reloaded.keepLiveDetails(from: live)
        #expect(reloaded.items.map(\.content).count(where: { $0 == .notice("Stopped") }) == 1)
    }

    // MARK: - Through the chat

    private func openThread(resume: JSONValue, cached: CachedThread? = nil) async throws
        -> (ChatThread, ScriptedGateway)
    {
        let gateway = ScriptedGateway()
        let channel = JSONRPCChannel(socket: gateway.socket, heartbeatInterval: .noProbe, probeAfter: .noProbe)
        await channel.start()
        let thread = ChatThread(contactID: "hermes", cached: cached, channel: { channel })
        thread.open(knownID: "stored-1", dialect: .legacy)
        _ = try await gateway.answer(0, method: "session.resume", result: resume)
        try await waitUntilOnMain { thread.isAttached }
        return (thread, gateway)
    }

    @Test func aRelaunchKeepsWhatTheCacheShowed() async throws {
        let cached = CachedThread(state: stoppedLive(), lastViewed: .now, unreadCount: 0)
        let (thread, _) = try await openThread(
            resume: ["session_id": "live-1", "running": false, "messages": stoppedHistory], cached: cached)
        let step = try #require(steps(thread.state).first)
        #expect(step.state == .failed)
        #expect(step.duration == 23)
        #expect(thread.state.items.map(\.content).contains(.notice("Stopped")))
        #expect(thread.state.items.last?.content == .assistant("Today's date is December 6, 2026."))
    }

    private let usage: JSONValue = [
        "input": 21, "output": 1_200, "calls": 7,
        "context_used": 13_600, "context_max": 1_000_000, "context_percent": 1, "context_estimated": false,
    ]

    @Test func anAnswerWithoutTheContextKeepsTheOneKnown() async throws {
        let (thread, gateway) = try await openThread(
            resume: ["session_id": "live-1", "running": false, "messages": .array([])])
        async let first: Void = thread.loadUsage()
        _ = try await gateway.answer(1, method: "session.usage", result: usage)
        await first
        // Reconnected to a gateway that hasn't built the chat's agent again yet: it knows nothing.
        async let second: Void = thread.loadUsage()
        _ = try await gateway.answer(2, method: "session.usage", result: [:])
        await second
        #expect(thread.usage?.context?.used == 13_600)
        #expect(thread.usage?.calls == 7)
    }

    @Test func theContextComesBackWithTheCache() throws {
        let thread = ChatThread(contactID: "hermes", channel: { nil })
        thread.usage = try #require(ChatUsage(usage))
        let relaunched = ChatThread(contactID: "hermes", cached: thread.cacheEntry, channel: { nil })
        #expect(relaunched.usage?.context?.max == 1_000_000)
    }
}
