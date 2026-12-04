import Foundation
import Observation
import Synchronization
import Testing

@testable import HermesKit

/// A reply shows whole when it ends, so its words mustn't redraw the chat as they come.
@MainActor
struct WholeReplyTests {
    private func event(_ type: String, _ text: String? = nil) -> GatewayEvent {
        GatewayEvent(type: type, sessionID: "s1", seq: nil, payload: text.map { ["text": .string($0)] } ?? [:])
    }

    /// Counts the changes to `thread.state` that `apply` sends.
    private func changes(of thread: ChatThread, _ apply: () -> Void) -> Bool {
        let changed = Mutex(false)
        withObservationTracking {
            _ = thread.state
        } onChange: {
            changed.withLock { $0 = true }
        }
        apply()
        return changed.withLock { $0 }
    }

    @Test func aReplysWordsChangeTheChatOnlyWhenTheyStartAndEnd() {
        let thread = ChatThread.sample("forge", state: ThreadState())
        thread.state.sendLocally("Hi")
        thread.apply(event("message.start"))
        thread.apply(event("thinking.delta", "(¬‿¬) pondering..."))
        // The first words end the thinking line and start "Typing…".
        #expect(changes(of: thread) { thread.apply(event("message.delta", "Hel")) })
        #expect(!changes(of: thread) { thread.apply(event("message.delta", "lo ")) })
        #expect(!changes(of: thread) { thread.apply(event("message.delta", "there.")) })
        // Calls read the words as they come.
        #expect(thread.state.draft == "Hello there.")
        #expect(changes(of: thread) { thread.apply(event("message.complete")) })
        #expect(thread.state.items.last?.content == .assistant("Hello there."))
    }
}
