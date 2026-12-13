import Foundation
import Testing

@testable import HermesKit

/// The chat on screen picked again in the sidebar or from its tile.
@MainActor
struct OpenedAgainTests {
    private let history = [
        HistoryMessage(role: "user", text: "Status?", timestamp: 50),
        HistoryMessage(role: "assistant", text: "Deploying", timestamp: 100),
        HistoryMessage(role: "assistant", text: "Done", timestamp: 200),
    ]

    private final class Counter {
        var count = 0
    }

    private func reply(_ thread: ChatThread, _ text: String) {
        thread.apply(GatewayEvent(type: "message.start", sessionID: "sample", seq: nil, payload: [:]))
        thread.apply(
            GatewayEvent(type: "message.complete", sessionID: "sample", seq: nil, payload: ["text": .string(text)]))
    }

    @Test func pickingAChatMarkedUnreadWhileOpenReadsItAndItsRepliesStayRead() {
        let thread = ChatThread.sample("forge", state: ThreadState(history: history, running: false))
        let reads = Counter()
        thread.wasRead = { reads.count += 1 }
        thread.isVisible = true
        _ = thread.opened()
        thread.markUnread(from: thread.state.items[1])

        thread.openedAgain()
        #expect(!thread.isMarkedUnread)
        // The NEW line goes above the message it was marked from.
        #expect(thread.newLine?.itemID(in: thread.state.items) == thread.state.items[1].id)

        // A goal's turns, one after another, while it's on screen.
        let before = reads.count
        for word in ["one", "two", "three"] { reply(thread, word) }
        #expect(thread.unreadCount == 0)
        #expect(reads.count == before + 3)
    }

    @Test func pickingTheChatJustOpenedLeavesItsNewLine() {
        // A click picks the chat it opens twice, as it's pressed and as it's let go.
        let thread = ChatThread.sample("forge", state: ThreadState(history: history, running: false))
        thread.unreadCount = 2
        thread.isVisible = true
        _ = thread.opened()
        let line = thread.newLine
        #expect(line != nil)

        thread.openedAgain()
        #expect(thread.newLine == line)
    }
}
