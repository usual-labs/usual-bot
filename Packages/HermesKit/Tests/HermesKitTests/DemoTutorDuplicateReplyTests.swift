import Foundation
import Testing

@testable import HermesKit

@MainActor
@Suite(.timeLimit(.minutes(2)))
struct DemoTutorDuplicateReplyTests {
    /// Send while Tutor's scripted reply is running. That reply's words must stay in one item.
    @Test func sendingDuringTutorsDemoReplyKeepsThatReplyInOnePiece() async throws {
        let model = AppModel.demo()
        let tutor = try #require(model.threads["tutor"])
        tutor.demoReplyPace = 0.25
        tutor.comeBackInDemo()
        try await waitUntilAttached(tutor)
        try await waitUntilOnMain(seen: { "running \(tutor.state.isRunning) draft \(tutor.state.draft)" }) {
            tutor.state.isRunning && !tutor.state.draft.isEmpty
        }
        let before = tutor.state.items.count
        tutor.send("And one more question, please.")
        try await waitUntilOnMain(seen: {
            "running \(tutor.state.isRunning) draft \(tutor.state.draft) items \(tutor.state.items.count)"
        }) {
            tutor.state.items.dropFirst(before).contains { item in
                if case .assistant(let text) = item.content {
                    text.contains("Let's practise.") && text.contains("Goedemorgen")
                } else {
                    false
                }
            }
        }
        let pieces = tutor.state.items.dropFirst(before).compactMap { item -> String? in
            if case .assistant(let text) = item.content, !text.isEmpty { text } else { nil }
        }
        #expect(
            !pieces.contains { $0.contains("Let's practise.") && !$0.contains("Goedemorgen") },
            "the reply was split: \(pieces)")
        #expect(
            pieces.filter { $0.contains("Let's practise.") && $0.contains("Goedemorgen") }.count == 1,
            "reply pieces: \(pieces)")
    }
}

@MainActor
private func waitUntilAttached(_ tutor: ChatThread) async throws {
    while !tutor.isAttached {
        // sleep-ok: the poll; Tutor's demo reconnect is an 8-second sleep in the chat itself
        try await Task.sleep(for: .milliseconds(20))
    }
}
