import Testing

@testable import HermesKit
@testable import UsualUI

/// Settings › General can hide tool activity. A background command ending isn't part of it: it can
/// end hours after the reply that started it, and the chat said it was running.
struct ToolActivityTests {
    private func result(_ detail: String) -> TranscriptItem {
        TranscriptItem(id: 0, content: .result(title: "", detail: detail))
    }

    @Test func aBackgroundCommandEndingStaysWithToolActivityHidden() {
        let finished = result(
            "Background process proc_1 completed normally (exit code 0).\nCommand: ./verify.sh\nOutput:\nok")
        #expect(!finished.isToolActivity)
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
