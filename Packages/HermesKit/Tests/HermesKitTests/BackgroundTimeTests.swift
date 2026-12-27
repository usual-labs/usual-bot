import Foundation
import Testing

@testable import HermesKit

/// Stopping built-in Tailscale holds the app's background time until the node has closed, or
/// until iOS takes the time back. A fake node whose close takes as long as the test says.
@MainActor
struct BackgroundTimeTests {
    /// Records what the app's `beginBackgroundTask`/`endBackgroundTask` were asked.
    @MainActor final class FakeApp {
        var begun: [String] = []
        var ended: [Int] = []
        var expire: (@MainActor () -> Void)?

        var time: BackgroundTime {
            BackgroundTime(
                begin: { name, expired in
                    self.begun.append(name)
                    self.expire = expired
                    return self.begun.count
                },
                end: { self.ended.append($0) })
        }
    }

    /// A node whose `close()` returns when `finish()` is called.
    @MainActor final class SlowNode {
        private var waiting: CheckedContinuation<Void, Never>?
        private var finished = false
        private(set) var closed = false

        func close() async {
            if !finished { await withCheckedContinuation { waiting = $0 } }
            closed = true
        }

        func finish() {
            finished = true
            waiting?.resume()
            waiting = nil
        }

        var isClosing: Bool { waiting != nil }
    }

    @Test func theHoldEndsOnlyOnceTheCloseHasReturned() async throws {
        let app = FakeApp()
        let node = SlowNode()
        let task = app.time.hold("Tailscale stop") { await node.close() }
        // Begun before `hold` returned: the caller may end its own hold next.
        #expect(app.begun == ["Tailscale stop"])
        try await waitUntilOnMain { node.isClosing }
        // sleep-ok: nothing happens to wait for: the hold must still be there a moment on
        try await Task.sleep(for: .milliseconds(50))
        #expect(app.ended.isEmpty)

        node.finish()
        await task.value
        #expect(node.closed)
        #expect(app.ended == [1])
    }

    @Test func atExpiryTheHoldEndsAndTheCloseFinishingLaterEndsNothingMore() async throws {
        let app = FakeApp()
        let node = SlowNode()
        let task = app.time.hold("Tailscale stop") { await node.close() }
        try await waitUntilOnMain { node.isClosing }

        app.expire?()
        #expect(app.ended == [1])

        node.finish()
        await task.value
        #expect(app.ended == [1])
    }
}
