import Testing

@testable import HermesKit
@testable import UsualUI

/// The Simple view hides tool activity: how a Bot works, not what it says. A background command's
/// notice is part of it, whatever its outcome: the Bot's reply after it says what happened.
struct ToolActivityTests {
    private func result(_ detail: String) -> TranscriptItem {
        TranscriptItem(id: 0, content: .result(title: "", detail: detail))
    }

    @Test func aBackgroundCommandsNoticeIsToolActivityWhateverItsOutcome() {
        let notices = [
            "Background process proc_1 completed normally (exit code 0).\nCommand: ./verify.sh\nOutput:\nok",
            "Background process proc_2 exited with code 1 (exit code 1).\nCommand: make\nOutput:\nerror",
            "Background process proc_3 terminated by user.\nCommand: sleep 99\nOutput:",
            "Background process proc_4 matched watch pattern \"ready\".\nCommand: ./serve\nMatched output:\nready",
            "Background process proc_5 heartbeat #2.\nCommand: ./watch\nOutput since last heartbeat:\n…",
            // Not a shape `ProcessReport` reads: still how the Bot works.
            "Background process proc_6 ended.",
        ]
        for notice in notices { #expect(result(notice).isToolActivity, "\(notice)") }
    }

    /// Hermes's other notes, routines and other Bots' messages are what the chat says.
    @Test func otherResultsAndMessagesStay() {
        #expect(!result("The calendar sync is back.").isToolActivity)
        #expect(!TranscriptItem(id: 0, content: .routine(name: "Inbox", output: "Nothing new.")).isToolActivity)
        #expect(
            !TranscriptItem(id: 0, content: .botMessage(from: "CMO", text: "Hi", isNote: false)).isToolActivity)
        #expect(!TranscriptItem(id: 0, content: .assistant("Done.")).isToolActivity)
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
