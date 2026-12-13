import Foundation
import Testing

@testable import HermesKit

@Suite("Reply times")
struct ReplyTimeTests {
    private let start = Date(timeIntervalSince1970: 1_800_000_000)

    private func event(_ type: String, _ payload: JSONValue = [:]) -> GatewayEvent {
        GatewayEvent(type: type, sessionID: "s", seq: nil, payload: payload)
    }

    private func at(_ seconds: TimeInterval) -> Date { start.addingTimeInterval(seconds) }

    /// A turn this device watched from start to end: 4 s thinking, a 12.5 s command, a quick
    /// thought, then 3 s before the reply's words, 46 s in all.
    private func watchedTurn() -> ThreadState {
        var state = ThreadState()
        state.sendLocally("Run the tests")
        state.apply(event("message.start"), at: at(0))
        state.apply(event("thinking.delta", ["text": "(◕‿◕) pondering"]), at: at(0.5))
        state.apply(
            event("tool.start", ["tool_id": "call-1", "name": "terminal", "context": "npm test"]), at: at(4.5))
        state.apply(event("tool.complete", ["tool_id": "call-1", "duration_s": 12.5]), at: at(17))
        state.apply(event("thinking.delta", ["text": "(◔_◔) mulling"]), at: at(17.2))
        state.apply(
            event("tool.start", ["tool_id": "call-2", "name": "read_file", "context": "log.txt"]), at: at(17.6))
        state.apply(
            event("tool.complete", ["tool_id": "call-2", "result": ["error": "No such file"]]), at: at(18))
        state.apply(event("reasoning.delta", ["text": "The tests pass."]), at: at(40))
        state.apply(event("message.delta", ["text": "All "]), at: at(43))
        state.apply(event("message.delta", ["text": "green."]), at: at(45))
        state.apply(event("message.complete", ["status": "complete"]), at: at(46))
        return state
    }

    @Test func aWatchedReplyKeepsItsStepsAndTimeUnderTheReply() throws {
        let state = watchedTurn()
        let reply = try #require(state.items.last { $0.content == .assistant("All green.") })
        let time = try #require(state.replyTimes[reply.id])
        #expect(time.seconds == 46)
        // The quick thought between the calls isn't a step of its own.
        let kinds: [ReplyTime.Step.Kind] = [
            .thinking, .tool(name: "terminal", context: "npm test"), .tool(name: "read_file", context: "log.txt"),
            .thinking,
        ]
        #expect(time.steps.map(\.kind) == kinds)
        #expect(time.steps.map(\.seconds) == [4, 12.5, nil, 3])
        // The gateway sent no time for the failed call, so it has none.
        #expect(time.steps.map(\.failed) == [false, false, true, false])
        #expect(state.replyBegan == nil)
    }

    @Test func theWorkingLineCountsFromTheTurnStarting() {
        var state = ThreadState()
        state.sendLocally("Hi")
        #expect(state.replyBegan == nil)
        state.apply(event("message.start"), at: at(0))
        // A second start in the same turn doesn't restart the count.
        state.apply(event("message.start"), at: at(9))
        #expect(state.replyBegan == at(0))
        state.endTurnLocally()
        #expect(state.replyBegan == nil)
    }

    @Test func aQuickReplyGetsNoTime() {
        var state = ThreadState()
        state.sendLocally("Hi")
        state.apply(event("message.start"), at: at(0))
        state.apply(event("message.delta", ["text": "Hello"]), at: at(2))
        state.apply(event("message.complete", ["status": "complete"]), at: at(3))
        #expect(state.replyTimes.isEmpty)
    }

    @Test func aTurnJoinedHalfwayOrAcrossADropGetsNoTime() {
        // Running when the chat attached: when it began isn't known.
        var joined = ThreadState(history: [HistoryMessage(role: "user", text: "Go")], running: true)
        #expect(joined.replyBegan == nil)
        joined.apply(event("message.delta", ["text": "Done."]), at: at(30))
        joined.apply(event("message.complete", ["status": "complete"]), at: at(31))
        #expect(joined.replyTimes.isEmpty)

        // Events missed in a drop, replayed at once: the count goes on, the steps aren't kept.
        var dropped = ThreadState()
        dropped.sendLocally("Go")
        dropped.apply(event("message.start"), at: at(0))
        dropped.missedReplyEvents()
        #expect(dropped.replyBegan == at(0))
        dropped.apply(event("message.delta", ["text": "Done."]), at: at(30))
        dropped.apply(event("message.complete", ["status": "complete"]), at: at(31))
        #expect(dropped.replyTimes.isEmpty)
    }

    @Test func hermesClearingItsSpinnerEndsThinking() throws {
        var state = ThreadState()
        state.sendLocally("Hi")
        state.apply(event("message.start"), at: at(0))
        state.apply(event("thinking.delta", ["text": "(◕‿◕) pondering"]), at: at(0))
        state.apply(event("message.delta", ["text": "Hello."]), at: at(4))
        // The model call returned: an empty one, then nothing until the turn ends.
        state.apply(event("thinking.delta", ["text": ""]), at: at(4.5))
        state.apply(event("message.complete", ["status": "complete"]), at: at(20))
        let time = try #require(state.replyTimes.values.first)
        #expect(time.steps.map(\.kind) == [.thinking])
        #expect(time.steps.map(\.seconds) == [4])
    }

    @Test func aTurnStartedInACatchUpGetsNoLine() {
        var state = ThreadState()
        state.beginReplay(missed: true)
        state.apply(event("message.start"), at: at(90))
        state.endReplay()
        #expect(state.replyBegan == at(90))
        state.apply(event("message.delta", ["text": "Done."]), at: at(100))
        state.apply(event("message.complete", ["status": "complete"]), at: at(120))
        #expect(state.replyTimes.isEmpty)
    }

    @Test func aTurnRunningWhenTheChatOpenedCountsFromTheGatewaysStart() {
        var state = ThreadState(history: [HistoryMessage(role: "user", text: "Go")], running: true)
        let now = at(100)
        state.adoptTurnStart(["turn_started_at": .number(at(40).timeIntervalSince1970)], now: now)
        #expect(state.replyBegan == at(40))
        // Nonsense, and a turn this device watched start, keep what they have.
        state.adoptTurnStart(["turn_started_at": .number(at(40).timeIntervalSince1970 * 1000)], now: now)
        #expect(state.replyBegan == at(40))
        var watched = ThreadState()
        watched.sendLocally("Go")
        watched.apply(event("message.start"), at: at(50))
        watched.adoptTurnStart(["turn_started_at": .number(at(48).timeIntervalSince1970)], now: now)
        #expect(watched.replyBegan == at(50))
        // It never gets a finished line: its steps weren't seen.
        state.apply(event("message.delta", ["text": "Done."]), at: at(110))
        state.apply(event("message.complete", ["status": "complete"]), at: at(111))
        #expect(state.replyTimes.isEmpty)
    }

    @Test func aTurnWithNoReplyHasNothingToPutItsTimeUnder() {
        var state = ThreadState()
        state.sendLocally("Go")
        state.apply(event("message.start"), at: at(0))
        state.apply(event("tool.start", ["tool_id": "call-1", "name": "terminal"]), at: at(1))
        state.apply(event("message.complete", ["status": "interrupted"]), at: at(20))
        #expect(state.replyTimes.isEmpty)
    }

    @Test func timesSurviveTheCacheAndOldCachesStillLoad() throws {
        let state = watchedTurn()
        let restored = try JSONDecoder().decode(
            ThreadState.self, from: JSONEncoder().encode(state.trimmed(to: CachedThread.itemLimit)))
        #expect(restored.replyTimes == state.replyTimes)
        // A trim that cuts the reply drops its time.
        #expect(state.trimmed(to: 0).replyTimes.isEmpty)
        let old = #"{"items":[],"draft":"","isRunning":false,"nextID":0,"turnStart":0}"#
        #expect(try JSONDecoder().decode(ThreadState.self, from: Data(old.utf8)).replyTimes.isEmpty)
    }

    @Test func aReloadedChatKeepsTheTimesItHad() throws {
        let live = watchedTurn()
        let history = [
            HistoryMessage(role: "user", text: "Run the tests", timestamp: start.timeIntervalSince1970),
            HistoryMessage(role: "tool", name: "terminal", context: "npm test", toolCallId: "call-1"),
            HistoryMessage(role: "assistant", text: "All green.", timestamp: at(46).timeIntervalSince1970),
        ]
        var reloaded = ThreadState(history: history, running: false)
        reloaded.keepLiveDetails(from: live)
        let reply = try #require(reloaded.items.last { $0.content == .assistant("All green.") })
        #expect(reloaded.replyTimes[reply.id]?.seconds == 46)
        #expect(reloaded.replyTimes.count == 1)
    }

    @Test func undoDropsTheTimesOfWhatItTookAway() throws {
        var state = watchedTurn()
        let prompt = try #require(state.items.first { $0.content == .user("Run the tests") })
        state.rewind(from: prompt.id)
        #expect(state.replyTimes.isEmpty)
    }

    @Test func roomMembersCountFromWhenTheGatewaySaysTheyStarted() {
        let now = at(0)
        let rows: [JSONValue] = [
            ["member_id": "atlas", "status": "running", "started_at": .number(at(-12).timeIntervalSince1970)],
            ["member_id": "forge", "status": "queued", "started_at": .number(at(-3).timeIntervalSince1970)],
            ["member_id": "scribe", "status": "running"],
            // Not a time this could be: milliseconds, or a clock far ahead.
            ["member_id": "ledger", "status": "running", "started_at": .number(at(-5).timeIntervalSince1970 * 1000)],
            ["member_id": "tutor", "status": "stopping", "started_at": .number(at(-40).timeIntervalSince1970)],
        ]
        #expect(RoomThread.startTimes(rows, now: now) == ["atlas": at(-12), "tutor": at(-40)])
    }
}
