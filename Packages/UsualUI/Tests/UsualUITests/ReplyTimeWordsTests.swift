import Foundation
import HermesKit
import Testing

@testable import UsualUI

@MainActor
struct ReplyTimeWordsTests {
    /// `steps` tool calls, with a stretch of thinking first, which the line doesn't count.
    private func time(steps: Int, seconds: TimeInterval) -> ReplyTime {
        let calls = (0..<steps).map {
            ReplyTime.Step(id: "\($0)", kind: .tool(name: "terminal", context: "make"), seconds: 2)
        }
        return ReplyTime(steps: [ReplyTime.Step(id: "t", kind: .thinking, seconds: 3)] + calls, seconds: seconds)
    }

    @Test func voiceOverReadsTheStepsAndTheTimeInWords() {
        #expect(ReplyTimeWords.spokenLine(time(steps: 6, seconds: 46.7)) == "6 steps, 46 seconds")
        #expect(ReplyTimeWords.spokenLine(time(steps: 1, seconds: 12)) == "1 step, 12 seconds")
        // A reply that only thought says only how long it took.
        #expect(ReplyTimeWords.spokenLine(time(steps: 0, seconds: 12)) == "12 seconds")
    }

    @Test func aStepTooQuickToMatterShowsNoTime() {
        #expect(ReplyTimeWords.step(ReplyTime.Step(id: "a", kind: .thinking, seconds: 0.4)) == nil)
        #expect(ReplyTimeWords.step(ReplyTime.Step(id: "b", kind: .thinking, seconds: nil)) == nil)
        #expect(ReplyTimeWords.step(ReplyTime.Step(id: "c", kind: .thinking, seconds: 3)) != nil)
    }
}
