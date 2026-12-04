import Foundation
import Observation
import Synchronization
import Testing

@testable import HermesKit

@MainActor
struct SidebarSummaryTests {
    private func event(_ type: String, _ payload: JSONValue = [:]) -> GatewayEvent {
        GatewayEvent(type: type, sessionID: "s1", seq: nil, payload: payload)
    }

    /// Whether `change` tells the sidebar to draw again.
    private func redraws(_ thread: ChatThread, _ change: () -> Void) -> Bool {
        let changed = Mutex(false)
        withObservationTracking {
            _ = thread.sidebar
            _ = thread.activity
        } onChange: {
            changed.withLock { $0 = true }
        }
        change()
        return changed.withLock { $0 }
    }

    @Test func theSidebarRedrawsOnlyWhenWhatItShowsOfAChatChanges() {
        let thread = ChatThread.sample("forge", state: ThreadState())
        #expect(redraws(thread) { thread.state.sendLocally("Ship it") })
        #expect(thread.sidebar.line?.text == "Ship it")
        #expect(thread.activity == .working)
        // A tool line changes the chat but not its newest message or what the Bot is doing.
        #expect(!redraws(thread) { thread.apply(event("tool.start", ["tool_id": "t1", "name": "terminal"])) })
        #expect(!redraws(thread) { thread.apply(event("tool.complete", ["tool_id": "t1"])) })
        #expect(
            redraws(thread) {
                thread.apply(event("message.delta", ["text": "Shipped."]))
                thread.apply(event("message.complete"))
            })
        #expect(thread.sidebar.line?.text == "Shipped.")
        #expect(thread.activity == .idle)
    }

    @Test func aChatFromTheCacheShowsItsNewestMessage() {
        var state = ThreadState()
        state.sendLocally("From before")
        let cached = CachedThread(state: state.trimmed(to: 60), lastViewed: nil, unreadCount: 0)
        let thread = ChatThread(contactID: "forge", cached: cached, channel: { nil })
        #expect(thread.sidebar.line?.text == "From before")
    }
}
