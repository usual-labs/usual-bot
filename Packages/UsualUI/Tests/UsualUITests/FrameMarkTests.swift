import Testing

@testable import UsualUI

@MainActor struct FrameMarkTests {
    /// Opening the chat on screen after the frame marks it read, which waits for the frame too: it
    /// mustn't wait for whatever wakes the run loop next, seconds later.
    @Test func workQueuedByWorkAfterTheFrameRunsInTheSamePass() {
        FrameMark.waiting = []
        var ran: [String] = []
        FrameMark.waiting.append {
            ran.append("open")
            FrameMark.afterCommit { ran.append("read") }
        }
        FrameMark.runWaiting()
        #expect(ran == ["open", "read"])
        #expect(FrameMark.waiting.isEmpty)
    }

    /// Work that queues itself again doesn't hold the main thread.
    @Test func workThatKeepsQueueingItselfStops() {
        FrameMark.waiting = []
        var runs = 0
        func again() {
            runs += 1
            FrameMark.afterCommit { again() }
        }
        FrameMark.waiting.append { again() }
        FrameMark.runWaiting()
        #expect(runs == FrameMark.passes)
        FrameMark.waiting = []
    }
}
