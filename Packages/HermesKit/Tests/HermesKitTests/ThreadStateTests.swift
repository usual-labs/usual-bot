import Foundation
import Testing

@testable import HermesKit

struct ThreadStateTests {
    private func event(_ type: String, _ payload: JSONValue = [:]) -> GatewayEvent {
        GatewayEvent(type: type, sessionID: "s1", seq: nil, payload: payload)
    }

    private func contents(_ state: ThreadState) -> [TranscriptItem.Content] {
        state.items.map(\.content)
    }

    @Test func historyGroupsConsecutiveToolRows() {
        let history = [
            HistoryMessage(role: "user", text: "Ship it"),
            HistoryMessage(role: "assistant", text: "On it."),
            HistoryMessage(role: "tool", name: "read_file", context: "package.json", toolCallId: "t1"),
            HistoryMessage(role: "tool", name: "terminal", context: "npm test", toolCallId: "t2"),
            HistoryMessage(role: "assistant", text: "  "),
            HistoryMessage(role: "assistant", text: "Done."),
            HistoryMessage(role: "system", text: "model switched"),
        ]
        let state = ThreadState(history: history, running: false)

        #expect(
            contents(state) == [
                .user("Ship it"), .assistant("On it."),
                .activity([
                    ToolStep(id: "t1", name: "read_file", context: "package.json", state: .done),
                    ToolStep(id: "t2", name: "terminal", context: "npm test", state: .done),
                ]),
                .assistant("Done."),
            ])
        #expect(!state.isRunning)
    }

    @Test func streamedReplyBecomesOneMessage() {
        var state = ThreadState()
        state.sendLocally("Hi")
        #expect(state.isRunning)
        state.apply(event("message.start"))
        state.apply(event("message.delta", ["text": "Hel"]))
        state.apply(event("message.delta", ["text": "lo!"]))
        #expect(state.draft == "Hello!")
        state.apply(event("message.complete", ["text": "Hello!", "status": "complete"]))

        #expect(contents(state) == [.user("Hi"), .assistant("Hello!")])
        #expect(state.draft.isEmpty)
        #expect(!state.isRunning)
    }

    @Test func toolCallsSplitTheReplyAroundOneActivityLine() {
        var state = ThreadState()
        state.apply(event("message.start"))
        state.apply(event("message.delta", ["text": "On it."]))
        state.apply(event("tool.start", ["tool_id": "t1", "name": "read_file", "context": "a.swift"]))
        #expect(state.draft.isEmpty)
        state.apply(event("tool.complete", ["tool_id": "t1", "name": "read_file", "duration_s": 1.5]))
        state.apply(event("tool.start", ["tool_id": "t2", "name": "terminal", "context": "swift test"]))
        state.apply(
            event("tool.complete", ["tool_id": "t2", "summary": "7 passed", "result": ["error": "exit 1"]]))
        state.apply(event("message.delta", ["text": "Done."]))
        state.apply(event("message.complete", ["text": "Done.", "status": "complete"]))

        #expect(
            contents(state) == [
                .assistant("On it."),
                .activity([
                    ToolStep(id: "t1", name: "read_file", context: "a.swift", duration: 1.5, state: .done),
                    // A command's error is what the terminal drawer shows it printed.
                    ToolStep(
                        id: "t2", name: "terminal", context: "swift test", summary: "7 passed", state: .failed,
                        output: "exit 1"),
                ]),
                .assistant("Done."),
            ])
    }

    /// The gateway's own rule for a failed call (`_tool_result_needs_user`): a non-zero exit with
    /// no error string, or `success`/`ok` false, fails too.
    @Test func stepFailsTheWayTheGatewayCountsIt() {
        let results: [(JSONValue, ToolStep.State)] = [
            (["output": "", "exit_code": 1, "error": .null], .failed),
            (["success": false], .failed),
            (["ok": false], .failed),
            (["error": "No live subagent"], .failed),
            (["error": "  "], .done),
            (["output": "ok", "exit_code": 0, "error": .null], .done),
            (["success": true], .done),
            ("plain text", .done),
        ]
        for (result, expected) in results {
            var state = ThreadState()
            state.apply(event("tool.start", ["tool_id": "t1", "name": "terminal"]))
            state.apply(event("tool.complete", ["tool_id": "t1", "result": result]))
            guard case .activity(let steps) = state.items.last?.content else {
                Issue.record("no activity for \(result)")
                continue
            }
            #expect(steps.first?.state == expected, "\(result)")
        }
    }

    @Test func unstreamedReplyArrivesWithCompletion() {
        var state = ThreadState()
        state.apply(event("message.start"))
        state.apply(event("message.complete", ["text": "Whole reply", "status": "complete"]))
        #expect(contents(state) == [.assistant("Whole reply")])
    }

    /// A reconnect can leave only the tail of a running reply; `message.complete` still has the
    /// last stretch, so the finished message is that stretch, once.
    @Test func aTailReplyTakesTheCompletionsWholeText() {
        var state = ThreadState()
        state.apply(event("message.start"))
        state.apply(event("message.delta", ["text": "…tail"]))
        state.apply(event("message.delta", ["text": " more"]))
        state.apply(event("message.complete", ["text": "The whole reply …tail more", "status": "complete"]))
        #expect(contents(state) == [.assistant("The whole reply …tail more")])
    }

    /// Hermes may strip the finished text while the stream ends in a newline.
    @Test func aTailEndingInANewlineTakesTheCompletionsText() {
        var state = ThreadState()
        state.apply(event("message.start"))
        state.apply(event("message.delta", ["text": "…tail"]))
        state.apply(event("message.delta", ["text": " more\n"]))
        state.apply(event("message.complete", ["text": "The whole reply …tail more", "status": "complete"]))
        #expect(contents(state) == [.assistant("The whole reply …tail more")])
    }

    /// What the Bot said before a tool is already sealed; completion's text is only the last
    /// stretch, so that earlier line must not come back, and the last stretch is whole.
    @Test func aTailAfterAToolDoesNotRepeatTheEarlierLine() {
        var state = ThreadState()
        state.apply(event("message.start"))
        state.apply(event("message.delta", ["text": "Checking…"]))
        state.apply(event("tool.start", ["tool_id": "t1", "name": "search", "context": "files"]))
        state.apply(event("tool.complete", ["tool_id": "t1", "name": "search"]))
        state.apply(event("message.delta", ["text": "…tail"]))
        state.apply(event("message.delta", ["text": " more"]))
        state.apply(event("message.complete", ["text": "The answer …tail more", "status": "complete"]))
        #expect(
            contents(state) == [
                .assistant("Checking…"),
                .activity([ToolStep(id: "t1", name: "search", context: "files", state: .done)]),
                .assistant("The answer …tail more"),
            ])
    }

    /// After a re-attach, the held draft and the replayed tail overlap: the reply so far is the
    /// held text plus what the tail adds, with the overlap once.
    @Test func aReplayOverlappingTheHeldReplyJoinsWithoutRepeating() {
        var held = ThreadState()
        held.apply(event("message.start"))
        held.apply(event("message.delta", ["text": "The start of the reply so far"]))

        var loaded = ThreadState(
            history: [HistoryMessage(role: "user", text: "Go")], running: true,
            inflight: InflightTurn(user: "", assistant: "the reply so far and the rest"))
        loaded.keepReplySoFar(from: held)
        #expect(loaded.draft == "The start of the reply so far and the rest")
    }

    /// The first stretch was still the draft when the link dropped. During the drop it sealed and a
    /// new stretch began with `"the"`. That word sits inside the earlier line by accident, so the
    /// reply so far is the new stretch, and completion finishes it once.
    @Test func aShortDraftInsideTheHeldLineDoesNotRestoreTheEarlierStretch() {
        var held = ThreadState()
        held.apply(event("message.start"))
        held.apply(event("message.delta", ["text": "Checking the code"]))

        var loaded = ThreadState(
            history: [
                HistoryMessage(role: "user", text: "Go"),
                HistoryMessage(role: "assistant", text: "Checking the code"),
            ], running: true, inflight: InflightTurn(user: "", assistant: "the"))
        loaded.keepReplySoFar(from: held)
        loaded.apply(event("message.delta", ["text": " fix"]))
        loaded.apply(event("message.delta", ["text": " is in."]))
        loaded.apply(event("message.complete", ["text": "the fix is in.", "status": "complete"]))
        #expect(
            contents(loaded) == [
                .user("Go"), .assistant("Checking the code"), .assistant("the fix is in."),
            ])
    }

    /// Nothing streamed during the drop, and the window held the end of what the chat already had:
    /// the held draft stays.
    @Test func aLongEndingOfTheHeldReplyKeepsTheHeldDraft() {
        let heldText = "abc … long enough tail"
        var held = ThreadState()
        held.apply(event("message.start"))
        held.apply(event("message.delta", ["text": .string(heldText)]))

        var loaded = ThreadState(
            history: [HistoryMessage(role: "user", text: "Go")], running: true,
            inflight: InflightTurn(user: "", assistant: String(heldText.suffix(20))))
        loaded.keepReplySoFar(from: held)
        #expect(loaded.draft == heldText)
    }

    /// A short overlap is not evidence the tail continues the held text, so the reply so far is
    /// the tail alone.
    @Test func aShortOverlapDoesNotJoinTheHeldReply() {
        var held = ThreadState()
        held.apply(event("message.start"))
        held.apply(event("message.delta", ["text": "Hello there"]))

        var loaded = ThreadState(
            history: [HistoryMessage(role: "user", text: "Go")], running: true,
            inflight: InflightTurn(user: "", assistant: "re and more"))
        loaded.keepReplySoFar(from: held)
        #expect(loaded.draft == "re and more")
    }

    @Test func aStreamedReplyMatchingCompletionStaysOneMessage() {
        var state = ThreadState()
        state.apply(event("message.start"))
        state.apply(event("message.delta", ["text": "Hello"]))
        state.apply(event("message.delta", ["text": "!"]))
        state.apply(event("message.complete", ["text": "Hello!", "status": "complete"]))
        #expect(contents(state) == [.assistant("Hello!")])
    }

    @Test func anInterruptedOrPartialTailKeepsWhatStreamed() {
        var interrupted = ThreadState()
        interrupted.apply(event("message.start"))
        interrupted.apply(event("message.delta", ["text": "…tail"]))
        interrupted.apply(event("message.complete", ["text": "The whole reply …tail", "status": "interrupted"]))
        #expect(contents(interrupted) == [.assistant("…tail"), .notice("Stopped")])

        var cutOff = ThreadState()
        cutOff.apply(event("message.start"))
        cutOff.apply(event("message.delta", ["text": "…tail"]))
        cutOff.apply(event("message.complete", ["text": "The whole reply …tail", "status": "partial"]))
        #expect(
            contents(cutOff) == [.assistant("…tail"), .notice("The reply may be incomplete.")])
    }

    @Test func aFailedTailKeepsTheErrorAndDropsTheFragment() {
        var state = ThreadState()
        state.apply(event("message.start"))
        state.apply(event("message.delta", ["text": "…tail"]))
        state.apply(event("message.complete", ["text": "Error: provider timed out", "status": "error"]))
        #expect(contents(state) == [.notice("Error: provider timed out")])
    }

    @Test func completionDoesNotRepeatInterimText() {
        var state = ThreadState()
        state.apply(event("message.start"))
        state.apply(event("message.delta", ["text": "Checking."]))
        state.apply(event("message.interim", ["text": "Checking.", "already_streamed": true]))
        state.apply(event("message.interim", ["text": "Not streamed note", "already_streamed": false]))
        state.apply(event("message.complete", ["text": "Not streamed note", "status": "complete"]))
        #expect(contents(state) == [.assistant("Checking."), .assistant("Not streamed note")])
    }

    @Test func stoppedTurnSaysSoAndSettlesRunningSteps() {
        var state = ThreadState()
        state.apply(event("message.start"))
        state.apply(event("tool.start", ["tool_id": "t1", "name": "terminal", "context": "sleep 60"]))
        state.apply(event("message.complete", ["text": "", "status": "interrupted"]))

        #expect(
            contents(state) == [
                .activity([ToolStep(id: "t1", name: "terminal", context: "sleep 60", state: .failed)]),
                .notice("Stopped"),
            ])
        #expect(!state.isRunning)
    }

    @Test func failedTurnShowsTheErrorAsANotice() {
        var state = ThreadState()
        state.apply(event("message.start"))
        state.apply(event("message.delta", ["text": "partial tex"]))
        state.apply(event("message.complete", ["text": "Error: provider timed out", "status": "error"]))
        #expect(contents(state) == [.notice("Error: provider timed out")])
    }

    @Test func otherSessionsEventsAndUnknownTypesAreHarmless() {
        var state = ThreadState()
        state.apply(event("status.update", ["kind": "goal", "text": "x"]))
        state.apply(event("tool.complete", ["tool_id": "missing"]))
        state.apply(event("error", ["message": "compression failed"]))
        #expect(contents(state) == [.notice("compression failed")])
    }

    /// The plan limit notice reads this: a fallback line in the reply running, gone with the reply.
    @Test func aFallbackLineMarksTheReplyRunningOnly() {
        var state = ThreadState()
        state.apply(event("message.start"))
        #expect(!state.isReplyingOnFallback)
        let text = "⚠️ Provider fallback: anthropic unavailable; using openrouter for this response."
        state.apply(event("status.update", ["kind": "warn", "text": .string(text)]))
        #expect(state.isReplyingOnFallback)
        state.apply(event("message.complete", ["text": "Done."]))
        #expect(!state.isReplyingOnFallback, "the reply ended")
        state.apply(event("message.start"))
        #expect(!state.isReplyingOnFallback, "the next reply hasn't said so")
    }

    @Test func aQuestionThatTimedOutSaysSoOnce() {
        var state = ThreadState()
        state.apply(event("message.start"))
        state.apply(event("tool.start", ["tool_id": "c1", "name": "clarify"]))
        // The legacy dialect withdraws the card with a reason first; the Webapp only has the result.
        state.addQuestionTimedOut()
        state.apply(event("tool.complete", ["tool_id": "c1", "result": ["responses": [], "outcome": "timed_out"]]))
        #expect(contents(state).filter { $0 == .notice(ThreadState.questionTimedOut) }.count == 1)

        var answered = ThreadState()
        answered.apply(event("message.start"))
        answered.apply(event("tool.start", ["tool_id": "c1", "name": "clarify"]))
        answered.apply(event("tool.complete", ["tool_id": "c1", "result": ["responses": [], "outcome": "submitted"]]))
        #expect(!contents(answered).contains(.notice(ThreadState.questionTimedOut)))
    }
}
