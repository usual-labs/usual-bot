import Testing

@testable import HermesKit
@testable import UsualUI

/// The Simple view hides tool activity: how a Bot works, not what it says. A background command's
/// notice is part of it, whatever its outcome.
struct ToolActivityTests {
    private func result(_ detail: String) -> TranscriptItem {
        TranscriptItem(id: 0, content: .result(title: "", detail: detail))
    }

    /// A row as the chat reads it from Hermes's history.
    private func row(_ text: String, kind: String) throws -> TranscriptItem {
        TranscriptItem(id: 0, content: try #require(GatewayTurn.content(text: text, kind: kind, title: nil)))
    }

    /// Hermes's own text for each (`format_process_notification` in
    /// `agent/completion_notices/rendering.py`). The Webapp stores a wake as `internal_notification`;
    /// a heartbeat and the watch notices keep their brackets there.
    @Test func aBackgroundCommandsNoticeIsToolActivityWhateverItsOutcome() throws {
        let notices: [(text: String, kind: String)] = [
            (
                "[IMPORTANT: Background process proc_1 completed normally (exit code 0).\nCommand: ./verify.sh\nOutput:\nok]",
                "process_complete"
            ),
            (
                "[IMPORTANT: Background process proc_2 exited (exit code 1).\nCommand: make\nOutput:\nerror]",
                "process_complete"
            ),
            (
                "[IMPORTANT: Background process proc_3 terminated by Hermes (exit code -15, SIGTERM).\nCommand: sleep 99\nOutput:\n]",
                "process_complete"
            ),
            (
                "[IMPORTANT: Background process proc_4 matched watch pattern \"ready\".\nCommand: ./serve\nMatched output:\nready]",
                "internal_notification"
            ),
            (
                """
                [Background process proc_5 heartbeat #2 — still running after 10m (next in 600s when there is new \
                output; you will also be told when it exits).
                Command: ./watch
                Output since last heartbeat:
                still going]
                """,
                "internal_notification"
            ),
            (
                """
                [IMPORTANT: Watch patterns disabled for process proc_6 — matched too often. Falling back to \
                notify_on_complete semantics; you'll get exactly one notification when the process exits.]
                """,
                "internal_notification"
            ),
            (
                """
                [IMPORTANT: Watch-pattern overflow: >15 notifications in 60s across all processes. Suppressing \
                further watch_match events for 120s.]
                """,
                "internal_notification"
            ),
            (
                "[IMPORTANT: Watch-pattern notifications resumed. 4 match event(s) were suppressed during the flood.]",
                "internal_notification"
            ),
            // Not a shape `ProcessReport` reads: still how the Bot works.
            ("[IMPORTANT: Background process proc_7 ended.]", "process_complete"),
        ]
        for notice in notices {
            let item = try row(notice.text, kind: notice.kind)
            guard case .result = item.content else {
                Issue.record("Not a result: \(notice.text)")
                continue
            }
            #expect(item.isToolActivity, "\(notice.text)")
        }
    }

    /// A guard: another Bot's answer that was lost or failed is what the chat says, not how this
    /// Bot works. Hermes sends it as a process notice too, but it reads as `.botAnswer`.
    @Test func anotherBotsLostOrFailedAnswerStays() throws {
        for (code, output) in [(0, "[… output truncated — showing last 0 chars]"), (1, "")] {
            let text = """
                [IMPORTANT: Background process proc_demo_ledger completed normally (exit code \(code)).
                Command: python3 ~/.hermes/hermes-agent/tools/bot_mode_dm.py --run-delivery --profile-home \
                ~/.hermes/profiles/ledger hermes -p ledger
                Output:
                \(output)
                ]
                """
            let item = try row(text, kind: "process_complete")
            guard case .botAnswer(let answers) = item.content else {
                Issue.record("Not another Bot's answer: \(item.content)")
                continue
            }
            #expect(answers.map(\.from) == ["ledger"])
            #expect(!item.isToolActivity)
        }
    }

    /// Hermes's other notes, routines and other Bots' messages are what the chat says.
    @Test func otherResultsAndMessagesStay() {
        #expect(!result("The calendar sync is back.").isToolActivity)
        #expect(!TranscriptItem(id: 0, content: .routine(name: "Inbox", output: "Nothing new.")).isToolActivity)
        #expect(
            !TranscriptItem(id: 0, content: .botMessage(from: "CMO", text: "Hi", isNote: false)).isToolActivity)
        #expect(!TranscriptItem(id: 0, content: .assistant("Done.")).isToolActivity)
    }

    /// Hermes can end a failed command's turn with no reply: the Simple view keeps that notice, as
    /// one plain line, so the failure leaves a trace. A reply after it, or one still on its way,
    /// says what happened instead.
    @Test func aFailedCommandNoReplyFollowedStaysInTheSimpleView() throws {
        let failed = "[IMPORTANT: Background process proc_2 exited (exit code 1).\nCommand: make\nOutput:\nerror]"
        let finished =
            "[IMPORTANT: Background process proc_1 completed normally (exit code 0).\nCommand: make\nOutput:\nok]"
        func item(_ id: Int, _ text: String) throws -> TranscriptItem {
            TranscriptItem(
                id: id, content: try #require(GatewayTurn.content(text: text, kind: "process_complete", title: nil)))
        }
        let unanswered = [
            TranscriptItem(id: 0, content: .user("Build it")),
            TranscriptItem(id: 1, content: .assistant("Building in the background.")),
            try item(2, failed),
            TranscriptItem(id: 3, content: .activity([])),
            try item(4, finished),
        ]
        #expect(unanswered.unansweredFailures(running: false) == [2])
        // Its turn may still bring a reply.
        #expect(Array(unanswered[..<3]).unansweredFailures(running: true).isEmpty)
        #expect(Array(unanswered[..<3]).unansweredFailures(running: false) == [2])
        let rows = TranscriptView.rows(
            of: unanswered, cardsAt: 5, showingTools: false, keeping: unanswered.unansweredFailures(running: false))
        #expect(rows.map(\.id) == [0, 1, 2, -1, -2])

        // Tool steps between it and the reply don't count.
        let answered = Array(unanswered[..<4]) + [TranscriptItem(id: 5, content: .assistant("make failed: error."))]
        #expect(answered.unansweredFailures(running: false).isEmpty)
        #expect(ProcessReport.plainFailure == "A background task failed")
    }

    @Test func helpersFinishingAreStillToolActivity() {
        let helpers = result(
            """
            A background subagent you dispatched earlier has finished.

            Original goal: Summarise the support inbox
            Status: completed   API calls: 4   Duration: 61.2s
            --- RESULT ---
            Five tickets, none urgent.
            """)
        #expect(HelperReport.parse(helpers.content.resultDetail ?? "") != nil)
        #expect(helpers.isToolActivity)
    }
}

private extension TranscriptItem.Content {
    var resultDetail: String? {
        if case .result(_, let detail) = self { return detail }
        return nil
    }
}
